from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from workwise.api.main import app
from workwise.core.security import create_access_token
from workwise.db.models import ExternalApplication, IdempotencyRecord, User
from workwise.db.session import get_db

BASE = "/v1/external-applications"
PAYLOAD = {"company": "Demo Studio", "role": "Backend Intern", "location": "Remote",
           "job_url": "https://jobs.lever.co/demo/role-123/apply?utm_source=demo#form",
           "source": "browser_capture", "submission_detected": True, "status": "applied",
           "applied_on": "2026-12-30", "notes": "Private note"}


def auth(user, key=None):
    headers = {"Authorization": f"Bearer {create_access_token(user.id)}"}
    if key:
        headers["Idempotency-Key"] = key
    return headers


def test_external_lifecycle_is_private_even_from_other_admins(db_client, auth_user, db_session):
    other = User(username="external_admin", password_hash="fixture", role="admin")
    db_session.add(other)
    db_session.commit()
    created = db_client.post(BASE, json=PAYLOAD)
    assert created.status_code == 201
    row = created.json()
    assert row["job_url"] == "https://jobs.lever.co/demo/role-123"
    assert "user_id" not in row and "identity" not in row
    path = f"{BASE}/{row['id']}"
    other_headers = auth(other)
    assert db_client.get(BASE, headers=other_headers).json() == []
    assert db_client.get(path, headers=other_headers).status_code == 404
    assert db_client.put(path, json={**PAYLOAD, "version": 1}, headers=other_headers).status_code == 404
    assert db_client.delete(path + "?version=1", headers=other_headers).status_code == 404
    updated = db_client.put(path, json={**PAYLOAD, "version": 1, "status": "interview"})
    assert updated.status_code == 200 and updated.json()["version"] == 2
    assert db_client.put(path, json={**PAYLOAD, "version": 1, "status": "rejected"}).status_code == 409
    assert db_client.delete(path + "?version=1").status_code == 409
    assert db_client.get(BASE + "?status=interview").json() == [updated.json()]
    assert db_client.get(BASE).headers["Cache-Control"] == "no-store"
    assert db_client.delete(path + "?version=2").status_code == 204
    assert db_client.get(path).status_code == 404


def test_capture_retry_replays_but_refresh_with_new_key_cannot_duplicate(db_client, db_session):
    first = db_client.post(BASE, json=PAYLOAD, headers={"Idempotency-Key": "capture-one"})
    assert first.status_code == 201
    retry = db_client.post(BASE, json=PAYLOAD, headers={"Idempotency-Key": "capture-one"})
    assert retry.status_code == 201 and retry.json() == first.json()
    assert retry.headers["Idempotency-Replayed"] == "true"
    assert db_client.post(BASE, json={**PAYLOAD, "role": "Changed"}, headers={"Idempotency-Key": "capture-one"}).status_code == 409
    assert db_client.post(BASE, json={**PAYLOAD, "company": "demo studio", "job_url": "https://jobs.lever.co/demo/role-123?utm_campaign=other"}, headers={"Idempotency-Key": "different-key"}).status_code == 409
    assert db_session.scalar(select(func.count()).select_from(ExternalApplication)) == 1
    assert db_session.scalar(select(func.count()).select_from(IdempotencyRecord)) == 1


def test_distinct_roles_and_users_remain_distinct(db_client, auth_user, db_session):
    other = User(username="external_candidate", password_hash="fixture")
    db_session.add(other)
    db_session.commit()
    assert db_client.post(BASE, json=PAYLOAD).status_code == 201
    assert db_client.post(BASE, json={**PAYLOAD, "role": "Frontend Intern"}).status_code == 201
    assert db_client.post(BASE, json=PAYLOAD, headers=auth(other)).status_code == 201
    assert len(db_client.get(BASE).json()) == 2
    assert len(db_client.get(BASE + "?limit=1&offset=1").json()) == 1


@pytest.mark.parametrize("changes", [{"company": "  "}, {"role": "x" * 201}, {"job_url": "javascript:alert(1)"},
    {"job_url": "https://user:pass@example.org/job"}, {"job_url": "https://example.org:bad/job"},
    {"job_url": "https://bad host/job"}, {"status": "hired"}, {"user_id": 1}, {"notes": "x" * 4001}])
def test_external_validation_rejects_unsafe_or_unbounded_input(db_client, changes):
    assert db_client.post(BASE, json={**PAYLOAD, **changes}).status_code == 422


def test_anonymous_reads_and_writes_are_denied(anonymous_client):
    assert anonymous_client.get(BASE).status_code == 401
    assert anonymous_client.post(BASE, json=PAYLOAD).status_code == 401


def test_concurrent_identical_captures_create_one_row(test_engine):
    # Independent committed sessions exercise the database unique constraint.
    with Session(test_engine) as db:
        user = User(username="external_concurrent", password_hash="fixture")
        db.add(user)
        db.commit()
        user_id = user.id
    barrier = Barrier(2)
    previous = app.dependency_overrides.copy()

    def sessions():
        with Session(test_engine) as db:
            yield db

    def send():
        with TestClient(app) as client:
            barrier.wait(timeout=15)
            return client.post(BASE, json=PAYLOAD, headers={"Authorization": f"Bearer {create_access_token(user_id)}"}).status_code

    app.dependency_overrides[get_db] = sessions
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(lambda _: send(), range(2))) == [201, 409]
        with Session(test_engine) as db:
            assert db.scalar(select(func.count()).select_from(ExternalApplication).where(ExternalApplication.user_id == user_id)) == 1
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)
        with Session(test_engine) as db:
            db.query(User).filter(User.id == user_id).delete()
            db.commit()
