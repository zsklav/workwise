from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import format_datetime
from threading import Barrier

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from workwise.api.main import app
from workwise.api.routes import email_imports
from workwise.core.security import create_access_token
from workwise.db.models import EmailImport, ExternalApplication, User
from workwise.db.session import get_db

BASE = "/v1/email-imports"
TRACKER = "/v1/external-applications"
ROLE = {"company": "Fictional Northwind Labs", "role": "Backend Intern", "job_url": "https://example.test/jobs/backend", "status": "applied"}
WHEN = datetime.now(timezone.utc) - timedelta(days=2)


def raw_email(*, body=None, company=ROLE["company"], role=ROLE["role"], message_id="root", reply=None, when=WHEN):
    mail = EmailMessage()
    mail["From"] = "Careers <careers@example.test>"
    mail["Subject"] = "Application update"
    mail["Message-ID"] = f"<{message_id}@example.test>"
    if when:
        mail["Date"] = format_datetime(when)
    if reply:
        mail["In-Reply-To"] = f"<{reply}@example.test>"
    mail.set_content(body if body is not None else f"Company: {company}\nRole: {role}\nApplication reference: WW-123\nWe invite you to an interview.")
    return mail.as_bytes()


def upload(client, raw=None, **kwargs):
    return client.post(BASE, content=raw if raw is not None else raw_email(**kwargs), headers={"Content-Type": "message/rfc822"})


def review_payload(email, application, **changes):
    return {"version": email["version"], "application_id": application["id"], "application_version": application["version"],
            "status": "interview", "acknowledge_conflict": True, **changes}


def test_import_preview_match_confirm_and_retry_are_separate_atomic_steps(db_client, db_session):
    application = db_client.post(TRACKER, json=ROLE).json()
    first = upload(db_client)
    assert first.status_code == 201 and first.headers["Cache-Control"] == "no-store"
    email = first.json()
    assert email["state"] == "pending" and email["suggested_status"] == "interview"
    assert not {"user_id", "fingerprint", "message_key", "thread_keys", "confirmed_request"}.intersection(email)
    assert db_client.get(f"{TRACKER}/{application['id']}").json()["status"] == "applied"
    duplicate = upload(db_client)
    assert duplicate.status_code == 200 and duplicate.json()["id"] == email["id"]
    detail = db_client.get(f"{BASE}/{email['id']}").json()
    assert detail["recommended_application_id"] == application["id"]
    assert detail["candidates"][0]["reasons"] == ["Company matches", "Role matches"]
    payload = review_payload(email, application)
    confirmed = db_client.post(f"{BASE}/{email['id']}/confirm", json=payload)
    assert confirmed.status_code == 200
    row = confirmed.json()
    assert (row["before_status"], row["confirmed_status"], row["application_version"]) == ("applied", "interview", 2)
    assert row["state"] == "confirmed" and row["version"] == 2
    assert db_client.post(f"{BASE}/{email['id']}/confirm", json=payload).json() == row
    assert db_client.get(f"{TRACKER}/{application['id']}").json()["version"] == 2
    assert db_client.post(f"{BASE}/{email['id']}/confirm", json={**payload, "status": "offer"}).status_code == 409
    assert db_session.scalar(select(func.count()).select_from(EmailImport)) == 1


def test_company_alone_never_selects_one_of_multiple_roles_and_manual_search_is_literal(db_client):
    backend = db_client.post(TRACKER, json=ROLE).json()
    frontend = db_client.post(TRACKER, json={**ROLE, "role": "Frontend Intern", "job_url": "https://example.test/jobs/frontend"}).json()
    email = upload(db_client, body="Company: Fictional Northwind Labs\nWe invite you to an interview.").json()
    detail = db_client.get(f"{BASE}/{email['id']}").json()
    assert detail["recommended_application_id"] is None
    assert {row["application"]["id"] for row in detail["candidates"]} == {backend["id"], frontend["id"]}
    assert db_client.get(f"{BASE}/{email['id']}?search=Frontend").json()["candidates"][0]["application"]["id"] == frontend["id"]
    assert db_client.get(f"{BASE}/{email['id']}?search=%25").json()["candidates"] == []


def test_thread_matching_uses_only_previously_confirmed_links_and_detects_role_conflicts(db_client):
    application = db_client.post(TRACKER, json=ROLE).json()
    root = upload(db_client).json()
    reply = upload(db_client, message_id="reply", reply="root", body="Your application has been received.").json()
    assert db_client.get(f"{BASE}/{reply['id']}").json()["candidates"] == []
    assert db_client.post(f"{BASE}/{root['id']}/confirm", json=review_payload(root, application)).status_code == 200
    detail = db_client.get(f"{BASE}/{reply['id']}").json()
    assert detail["recommended_application_id"] == application["id"]
    assert "Reply to" in detail["candidates"][0]["reasons"][0]
    conflict = upload(db_client, message_id="different-role", reply="root", role="Frontend Intern").json()
    detail = db_client.get(f"{BASE}/{conflict['id']}").json()
    assert detail["recommended_application_id"] is None
    assert any("differ" in reason for reason in detail["candidates"][0]["reasons"])


def test_identical_company_and_role_need_listing_disambiguation_and_url_search(db_client):
    first = db_client.post(TRACKER, json=ROLE).json()
    second = db_client.post(TRACKER, json={**ROLE, "job_url": "https://example.test/jobs/backend-second"}).json()
    email = upload(db_client).json()
    detail = db_client.get(f"{BASE}/{email['id']}").json()
    assert detail["recommended_application_id"] is None
    assert {row["application"]["id"] for row in detail["candidates"]} == {first["id"], second["id"]}
    found = db_client.get(f"{BASE}/{email['id']}?search=backend-second").json()["candidates"]
    assert len(found) == 1 and found[0]["application"]["id"] == second["id"]


def test_stale_application_or_review_revision_never_partially_confirms(db_client, db_session):
    application = db_client.post(TRACKER, json=ROLE).json()
    email = upload(db_client).json()
    edited = db_client.put(f"{TRACKER}/{application['id']}", json={**ROLE, "version": 1, "notes": "Newer manual edit"}).json()
    assert db_client.post(f"{BASE}/{email['id']}/confirm", json=review_payload(email, application)).status_code == 409
    assert db_session.get(EmailImport, email["id"]).state == "pending"
    assert db_client.get(f"{TRACKER}/{application['id']}").json()["notes"] == "Newer manual edit"
    assert db_client.post(f"{BASE}/{email['id']}/confirm", json=review_payload(email, edited, version=9)).status_code == 409
    assert db_client.post(f"{BASE}/{email['id']}/confirm", json=review_payload(email, edited, acknowledge_conflict=False)).status_code == 422
    assert db_client.post(f"{BASE}/{email['id']}/confirm", json=review_payload(email, edited)).status_code == 200


def test_late_and_undated_mail_cannot_rollback_even_after_deleting_newer_receipt(db_client):
    application = db_client.post(TRACKER, json=ROLE).json()
    newer = upload(db_client, message_id="newer", when=WHEN + timedelta(hours=12)).json()
    assert db_client.post(f"{BASE}/{newer['id']}/confirm", json=review_payload(newer, application)).status_code == 200
    assert db_client.delete(f"{BASE}/{newer['id']}?version=2").status_code == 204
    for index, when in enumerate([WHEN, None]):
        older = upload(db_client, message_id=f"old-{index}", when=when, body="Thank you for applying.").json()
        current = db_client.get(f"{TRACKER}/{application['id']}").json()
        detail = db_client.get(f"{BASE}/{older['id']}?search=Backend").json()
        assert detail["candidates"][0]["status_update_blocked"] is True
        payload = review_payload(older, current, status="applied")
        assert db_client.post(f"{BASE}/{older['id']}/confirm", json=payload).status_code == 409
        assert db_client.post(f"{BASE}/{older['id']}/confirm", json={**payload, "status": "interview"}).status_code == 200
    final = db_client.get(f"{TRACKER}/{application['id']}").json()
    assert final["status"] == "interview" and final["last_email_at"] is not None


def test_email_and_match_privacy_includes_other_admins_and_cross_owner_confirm(db_client, db_session):
    other = User(username="email_other_admin", password_hash="fixture", role="admin")
    db_session.add(other)
    db_session.commit()
    headers = {"Authorization": f"Bearer {create_access_token(other.id)}"}
    application = db_client.post(TRACKER, json=ROLE).json()
    email = upload(db_client).json()
    assert db_client.get(BASE, headers=headers).json() == []
    path = f"{BASE}/{email['id']}"
    assert db_client.get(path, headers=headers).status_code == 404
    assert db_client.post(path + "/confirm", headers=headers, json=review_payload(email, application)).status_code == 404
    assert db_client.post(path + "/dismiss", headers=headers, json={"version": 1}).status_code == 404
    assert db_client.delete(path + "?version=1", headers=headers).status_code == 404
    own_other = db_client.post(TRACKER, headers=headers, json=ROLE).json()
    assert db_client.post(path + "/confirm", json=review_payload(email, own_other)).status_code == 404
    other_email = db_client.post(BASE, headers={**headers, "Content-Type": "message/rfc822"}, content=raw_email()).json()
    detail = db_client.get(f"{BASE}/{other_email['id']}", headers=headers).json()
    assert [candidate["application"]["id"] for candidate in detail["candidates"]] == [own_other["id"]]


def test_dismiss_delete_and_application_removal_preserve_explicit_meaning(db_client):
    application = db_client.post(TRACKER, json=ROLE).json()
    email = upload(db_client).json()
    path = f"{BASE}/{email['id']}"
    assert db_client.post(path + "/dismiss", json={"version": 1}).json()["state"] == "dismissed"
    assert db_client.get(f"{TRACKER}/{application['id']}").json()["version"] == 1
    assert db_client.post(path + "/confirm", json=review_payload(email, application, version=2)).status_code == 409
    assert db_client.delete(path + "?version=1").status_code == 409
    assert db_client.delete(path + "?version=2").status_code == 204
    email = upload(db_client).json()
    assert db_client.post(f"{BASE}/{email['id']}/confirm", json=review_payload(email, application)).status_code == 200
    assert db_client.delete(f"{TRACKER}/{application['id']}?version=2").status_code == 204
    kept = db_client.get(f"{BASE}/{email['id']}").json()["email"]
    assert kept["application_id"] is None and kept["confirmed_status"] == "interview"


def test_request_type_size_streaming_and_invalid_email_are_bounded_and_redacted(db_client):
    assert db_client.post(BASE, content=raw_email(), headers={"Content-Type": "message/rfc822", "Authorization": ""}).status_code == 401
    assert db_client.post(BASE, content=raw_email()).status_code == 415
    assert upload(db_client, raw=b"x" * (256 * 1024 + 1)).status_code == 413
    assert db_client.post(BASE, content=iter([b"x" * 200000, b"y" * 100000]), headers={"Content-Type": "message/rfc822"}).status_code == 413
    invalid = upload(db_client, raw=b"private-password-should-not-echo")
    assert invalid.status_code == 422 and "private-password" not in invalid.text
    email = upload(db_client).json()
    invalid = db_client.post(f"{BASE}/{email['id']}/confirm", json={"version": "secret-private-value"})
    assert invalid.status_code == 422 and "secret-private-value" not in invalid.text


def test_confirmation_failure_rolls_back_application_and_receipt_together(db_client, db_session, monkeypatch):
    application = db_client.post(TRACKER, json=ROLE).json()
    email = upload(db_client).json()

    def fail_after_flush(session):
        session.flush()
        raise RuntimeError("Injected transaction failure")

    monkeypatch.setattr(email_imports, "commit_versioned", fail_after_flush)
    response = db_client.post(f"{BASE}/{email['id']}/confirm", json=review_payload(email, application))
    assert response.status_code == 500
    assert "Injected transaction" not in response.text
    db_session.expire_all()
    assert db_client.get(f"{TRACKER}/{application['id']}").json()["status"] == "applied"
    assert db_client.get(f"{BASE}/{email['id']}").json()["email"]["state"] == "pending"


def test_concurrent_uploads_and_confirms_have_one_committed_effect(test_engine):
    with Session(test_engine) as db:
        owner = User(username="email_concurrent", password_hash="fixture")
        db.add(owner)
        db.flush()
        application = ExternalApplication(user_id=owner.id, identity="email-concurrent", **ROLE, source="manual")
        db.add(application)
        db.commit()
        user_id, application_id = owner.id, application.id
    previous = app.dependency_overrides.copy()
    barrier = Barrier(2)
    headers = {"Authorization": f"Bearer {create_access_token(user_id)}"}

    def sessions():
        with Session(test_engine) as session:
            yield session

    app.dependency_overrides[get_db] = sessions
    try:
        def send_upload(_):
            with TestClient(app) as client:
                barrier.wait(timeout=15)
                return client.post(BASE, content=raw_email(), headers={**headers, "Content-Type": "message/rfc822"})
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(send_upload, range(2)))
        assert sorted(row.status_code for row in responses) == [200, 201]
        email = responses[0].json()
        payload = review_payload(email, {"id": application_id, "version": 1})
        barrier.reset()

        def send_confirm(_):
            with TestClient(app) as client:
                barrier.wait(timeout=15)
                return client.post(f"{BASE}/{email['id']}/confirm", json=payload, headers=headers)
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(send_confirm, range(2)))
        assert all(row.status_code in {200, 409} for row in responses)
        assert any(row.status_code == 200 for row in responses)
        with Session(test_engine) as db:
            assert db.scalar(select(func.count()).select_from(EmailImport).where(EmailImport.user_id == user_id)) == 1
            row = db.get(ExternalApplication, application_id)
            assert row.status == "interview" and row.version == 2
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)
        with Session(test_engine) as db:
            db.query(User).filter(User.id == user_id).delete()
            db.commit()
