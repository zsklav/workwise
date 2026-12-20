"""Cursor-feed contracts against PostgreSQL, including changes between pages."""
from datetime import datetime, timezone

import pytest
from sqlalchemy import event

from workwise.db.models import Company, Job


@pytest.fixture
def feed_data(db_session, auth_user):
    first = Company(name="Feed Co", owner_id=auth_user.id)
    second = Company(name="Other Feed Co", owner_id=auth_user.id)
    db_session.add_all([first, second])
    db_session.flush()
    jobs = [
        Job(title="Backend Engineer", location="Remote", company_id=first.id,
            description="100% Python", remote=True, job_type="full_time", salary_max=1500),
        Job(title="Data Analyst", location="Pune", company_id=second.id,
            remote=False, job_type="contract", salary_max=1200),
        Job(title="Hidden Backend", location="Remote", company_id=first.id,
            remote=True, deleted_at=datetime.now(timezone.utc)),
        Job(title="Backend Intern", location="Remote", company_id=first.id,
            remote=True, job_type="internship", salary_max=500),
        Job(title="Platform_Engineer", location="Remote", company_id=second.id,
            remote=True, job_type="full_time", salary_max=2500),
        Job(title="Frontend Engineer", location="Delhi", company_id=first.id,
            remote=False, job_type="part_time"),
    ]
    db_session.add_all(jobs)
    db_session.commit()
    return {"jobs": jobs, "company": first, "other_company": second,
            "visible": [job for job in jobs if job.deleted_at is None]}


def ids(page):
    return [item["id"] for item in page["items"]]


def test_feed_is_public_and_legacy_alias_matches(anonymous_client, feed_data):
    response = anonymous_client.get("/v1/jobs/feed")
    assert response.status_code == 200
    page = response.json()
    assert ids(page) == [job.id for job in feed_data["visible"]]
    assert page["next_after_id"] is None
    assert page["items"][0]["company"] == "Feed Co"
    assert "X-Total-Count" not in response.headers
    assert anonymous_client.get("/jobs/feed").json() == page
    paths = anonymous_client.get("/openapi.json").json()["paths"]
    assert "/v1/jobs/feed" in paths and "/jobs/feed" not in paths


def test_feed_can_walk_all_pages_without_duplicates(anonymous_client, feed_data):
    seen = []
    params = {"limit": 2}
    for _ in range(4):
        response = anonymous_client.get("/v1/jobs/feed", params=params)
        assert response.status_code == 200
        page = response.json()
        seen.extend(ids(page))
        if page["next_after_id"] is None:
            break
        assert page["next_after_id"] == page["items"][-1]["id"]
        params["after_id"] = page["next_after_id"]
    else:
        pytest.fail("The feed did not terminate")
    assert seen == [job.id for job in feed_data["visible"]]
    assert len(seen) == len(set(seen))


def test_feed_empty_page_has_no_continuation(anonymous_client):
    assert anonymous_client.get("/v1/jobs/feed").json() == {"items": [], "next_after_id": None}


def test_feed_exact_limit_does_not_advertise_another_page(anonymous_client, feed_data):
    page = anonymous_client.get("/v1/jobs/feed", params={"limit": 5}).json()
    assert len(page["items"]) == 5
    assert page["next_after_id"] is None
    assert anonymous_client.get("/v1/jobs/feed", params={"after_id": page["items"][-1]["id"]}).json() == {
        "items": [], "next_after_id": None,
    }


@pytest.mark.parametrize(("params", "positions"), [
    ({"company": "Feed Co"}, [0, 3, 5]),
    ({"company": "feed co"}, []),
    ({"company_id": "first"}, [0, 3, 5]),
    ({"remote": "true"}, [0, 3, 4]),
    ({"job_type": "full_time"}, [0, 4]),
    ({"min_salary": 1300}, [0, 4]),
    ({"q": "BACKEND"}, [0, 3]),
    ({"q": "pune"}, [1]),
    ({"q": "100%"}, [0]),
    ({"q": "_"}, [4]),
    ({"company": "Feed Co", "remote": "true", "job_type": "internship"}, [3]),
    ({"company": "Other Feed Co", "company_id": "first"}, []),
])
def test_feed_applies_filters_before_pagination(anonymous_client, feed_data, params, positions):
    params = dict(params)
    if params.get("company_id") == "first":
        params["company_id"] = feed_data["company"].id
    response = anonymous_client.get("/v1/jobs/feed", params=params)
    assert response.status_code == 200
    assert ids(response.json()) == [feed_data["jobs"][index].id for index in positions]


def test_feed_continuation_preserves_the_requested_filter(anonymous_client, feed_data):
    params = {"q": "backend", "limit": 1}
    first = anonymous_client.get("/v1/jobs/feed", params=params).json()
    assert ids(first) == [feed_data["jobs"][0].id]
    params["after_id"] = first["next_after_id"]
    last = anonymous_client.get("/v1/jobs/feed", params=params).json()
    assert ids(last) == [feed_data["jobs"][3].id]
    assert last["next_after_id"] is None


def test_deleted_cursor_row_does_not_shift_the_next_page(anonymous_client, db_session, feed_data):
    first = anonymous_client.get("/v1/jobs/feed", params={"limit": 2}).json()
    boundary = feed_data["jobs"][1]
    assert first["next_after_id"] == boundary.id
    boundary.deleted_at = datetime.now(timezone.utc)
    db_session.commit()
    second = anonymous_client.get("/v1/jobs/feed", params={"after_id": boundary.id}).json()
    assert ids(second) == [job.id for job in feed_data["jobs"][3:]]
    assert second["next_after_id"] is None


def test_feed_can_include_new_higher_ids_between_requests(anonymous_client, db_session, feed_data):
    first = anonymous_client.get("/v1/jobs/feed", params={"limit": 2}).json()
    new_job = Job(title="New posting", company_id=feed_data["company"].id, location="Remote")
    db_session.add(new_job)
    db_session.commit()
    rest = anonymous_client.get("/v1/jobs/feed", params={"after_id": first["next_after_id"]}).json()
    assert ids(first) + ids(rest) == [job.id for job in feed_data["visible"]] + [new_job.id]


def test_feed_default_page_size_is_twenty(anonymous_client, db_session, feed_data):
    db_session.add_all([
        Job(title=f"Extra {index}", company_id=feed_data["company"].id, location="Remote")
        for index in range(20)
    ])
    db_session.commit()
    first = anonymous_client.get("/v1/jobs/feed").json()
    assert len(first["items"]) == 20
    assert first["next_after_id"] == first["items"][-1]["id"]
    last = anonymous_client.get("/v1/jobs/feed", params={"after_id": first["next_after_id"]}).json()
    assert len(last["items"]) == 5
    assert last["next_after_id"] is None


def test_feed_uses_one_job_query_without_offset_or_total_count(anonymous_client, db_connection, feed_data):
    statements = []

    def capture(connection, cursor, statement, parameters, context, executemany):
        normalized = statement.lower()
        if normalized.lstrip().startswith("select") and "jobs.id" in normalized:
            statements.append(normalized)

    event.listen(db_connection, "before_cursor_execute", capture)
    try:
        response = anonymous_client.get("/v1/jobs/feed", params={"limit": 2, "after_id": feed_data["jobs"][0].id})
    finally:
        event.remove(db_connection, "before_cursor_execute", capture)
    assert response.status_code == 200
    assert len(statements) == 1
    assert "offset" not in statements[0] and "count(" not in statements[0]


@pytest.mark.parametrize("params", [
    {"limit": 0}, {"limit": 101}, {"after_id": 0}, {"after_id": -1},
    {"after_id": "1.5"}, {"after_id": "invalid"}, {"after_id": 2_147_483_648},
])
def test_feed_rejects_invalid_page_parameters(anonymous_client, params):
    assert anonymous_client.get("/v1/jobs/feed", params=params).status_code == 422
