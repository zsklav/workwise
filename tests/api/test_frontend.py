from datetime import datetime, timezone

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import event

from workwise.api.frontend import mount_frontend
from workwise.core.security import create_access_token
from workwise.db.models import Company, Job, JobApplication, User


@pytest.fixture
def dashboard(db_session, anonymous_client):
    users = {name: User(username=f"dashboard_{name}", password_hash="not-used-for-login", role=role)
             for name, role in (("owner", "member"), ("candidate", "member"), ("other", "member"), ("admin", "admin"))}
    db_session.add_all(users.values())
    db_session.flush()
    companies = [Company(name=f"Dashboard company {index}", owner_id=users[owner].id)
                 for index, owner in enumerate(("owner", "owner", "other"))]
    db_session.add_all(companies)
    db_session.flush()
    jobs = [Job(title=f"Dashboard role {index}", company_id=company.id, location="Remote")
            for index, company in enumerate(companies)]
    db_session.add_all(jobs)
    db_session.flush()
    applications = [JobApplication(job_id=jobs[index].id, applicant_id=users[person].id,
                                   cover_letter=f"Private note from {person}", status=status)
                    for index, person, status in ((0, "candidate", "applied"), (0, "other", "applied"), (1, "candidate", "shortlisted"))]
    db_session.add_all(applications)
    db_session.commit()
    return anonymous_client, users, companies, jobs, applications


def headers(users, name):
    return {"Authorization": f"Bearer {create_access_token(users[name].id)}"}


@pytest.mark.parametrize("path", ["/v1/companies/mine", "/v1/applications/mine/summary", "/v1/jobs/1/applications/summary"])
def test_dashboard_reads_require_authentication(anonymous_client, path):
    assert anonymous_client.get(path).status_code == 401


def test_owned_companies_are_private_paginated_and_not_expanded_for_admin(dashboard):
    client, users, companies, _, _ = dashboard
    response = client.get("/v1/companies/mine?limit=1&offset=1", headers=headers(users, "owner"))
    assert response.status_code == 200
    assert [item["id"] for item in response.json()] == [companies[1].id]
    assert response.headers["Cache-Control"] == "no-store"
    assert "owner_id" not in response.json()[0]
    assert client.get("/v1/companies/mine", headers=headers(users, "admin")).json() == []
    assert client.get("/v1/companies/mine?limit=101", headers=headers(users, "owner")).status_code == 422


def test_applicant_summary_preserves_privacy_filters_and_closed_listing_history(dashboard, db_session):
    client, users, companies, jobs, applications = dashboard
    jobs[0].deleted_at = datetime.now(timezone.utc)
    db_session.commit()
    response = client.get("/v1/applications/mine/summary", headers=headers(users, "candidate"))
    assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
    rows = response.json()
    assert [item["id"] for item in rows] == [applications[0].id, applications[2].id]
    assert rows[0]["job_title"] == jobs[0].title and rows[0]["company"] == companies[0].name
    assert rows[0]["job_deleted"] is True
    assert rows[0]["applicant_username"] == users["candidate"].username
    assert "password_hash" not in rows[0] and "email" not in rows[0]
    selected = client.get("/v1/applications/mine/summary?status=shortlisted&limit=1", headers=headers(users, "candidate"))
    assert [item["id"] for item in selected.json()] == [applications[2].id]
    paged = client.get("/v1/applications/mine/summary?limit=1&offset=1", headers=headers(users, "candidate"))
    assert [item["id"] for item in paged.json()] == [applications[2].id]


def test_candidate_summary_is_only_available_to_company_owner_or_admin(dashboard, db_session):
    client, users, _, jobs, applications = dashboard
    path = f"/v1/jobs/{jobs[0].id}/applications/summary"
    for name in ("candidate", "other"):
        assert client.get(path, headers=headers(users, name)).status_code == 403
    for name in ("owner", "admin"):
        response = client.get(path, headers=headers(users, name))
        assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
        assert [row["id"] for row in response.json()] == [applications[0].id, applications[1].id]
    jobs[0].deleted_at = datetime.now(timezone.utc)
    db_session.commit()
    assert client.get(path, headers=headers(users, "owner")).status_code == 404


def test_summary_read_uses_one_joined_application_query(dashboard, db_connection):
    client, users, _, _, _ = dashboard
    statements = []

    def capture(connection, cursor, statement, parameters, context, many):
        if statement.lstrip().upper().startswith("SELECT") and "FROM job_applications" in statement:
            statements.append(statement)

    event.listen(db_connection, "before_cursor_execute", capture)
    try:
        response = client.get("/v1/applications/mine/summary", headers=headers(users, "candidate"))
    finally:
        event.remove(db_connection, "before_cursor_execute", capture)
    assert response.status_code == 200 and len(response.json()) == 2
    assert len(statements) == 1
    assert "JOIN users" in statements[0] and "JOIN jobs" in statements[0] and "JOIN companies" in statements[0]


def test_static_frontend_is_optional_and_does_not_mask_api_404s_or_use_db(tmp_path):
    def unavailable_database():
        raise RuntimeError("The database must not be needed to load static files")

    app = FastAPI(dependencies=[Depends(unavailable_database)])
    assert mount_frontend(app, tmp_path) is False
    (tmp_path / "index.html").write_text("<h1>WorkWise</h1>", encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app.js").write_text("console.log('ready')", encoding="utf-8")
    assert mount_frontend(app, tmp_path) is True
    with TestClient(app) as client:
        assert client.get("/app/").text == "<h1>WorkWise</h1>"
        assert client.get("/app/assets/app.js").status_code == 200
        assert client.get("/app/missing.js").status_code == 404
        assert client.get("/v1/missing").json() == {"detail": "Not Found"}
