"""Private external tracker. Admin/employer roles never widen access here."""
from datetime import date, datetime, timezone
import hashlib
import json
from typing import Annotated, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, TypeAdapter, field_validator
from psycopg.errors import UniqueViolation
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from workwise.api.concurrency import commit_versioned, require_version
from workwise.api.dependencies import DbSession
from workwise.api.idempotency import IdempotencyKey, reserve, response as keyed_response
from workwise.core.security import CurrentUser
from workwise.db.models import ExternalApplication

router = APIRouter(prefix="/external-applications", tags=["external applications"])
ExternalStatus = Literal["saved", "applied", "assessment", "interview", "offer", "rejected", "withdrawn"]
HTTP_URL = TypeAdapter(HttpUrl)


def canonical_url(value: str) -> str:
    """Keep role identifiers, drop tracking/auth query data; never fetch a supplied URL."""
    try:
        if "\\" in value:
            raise ValueError
        value = str(HTTP_URL.validate_python(value))
        url = urlsplit(value.strip())
        if url.scheme not in {"http", "https"} or not url.hostname or url.username or url.password or "\\" in value:
            raise ValueError
        port = url.port
        host = url.hostname.lower()
        netloc = f"[{host}]" if ":" in host else host
        if port and (url.scheme, port) not in {("http", 80), ("https", 443)}:
            netloc += f":{port}"
        path = url.path.rstrip("/") or "/"
        if host in {"jobs.lever.co", "jobs.eu.lever.co"} and path.endswith("/apply"):
            path = path[:-6]
        pairs = [(k, v) for k, v in parse_qsl(url.query) if k.lower() in {"gh_jid", "jobid", "job_id", "id"}]
        if host == "greenhouse.io" or host.endswith(".greenhouse.io"):
            pairs.extend((k, v) for k, v in parse_qsl(url.query) if k in {"for", "token"})
        result = urlunsplit((url.scheme.lower(), netloc, path, urlencode(sorted(pairs)), ""))
        if len(result) > 2048:
            raise ValueError
        return result
    except (ValueError, TypeError):
        raise ValueError("Use a valid http(s) job URL without embedded credentials") from None


class ExternalCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    company: str = Field(min_length=1, max_length=200)
    role: str = Field(min_length=1, max_length=200)
    location: str | None = Field(default=None, max_length=200)
    job_url: str = Field(min_length=1, max_length=2048)
    source: Literal["browser_capture", "manual"] = "manual"
    submission_detected: bool = False
    status: ExternalStatus = "saved"
    applied_on: date | None = None
    notes: str | None = Field(default=None, max_length=4000)

    @field_validator("company", "role")
    @classmethod
    def clean_label(cls, value):
        value = " ".join(value.split())
        if not value:
            raise ValueError("Must not be blank")
        return value

    _url = field_validator("job_url")(canonical_url)


class ExternalUpdate(ExternalCreate):
    version: int = Field(gt=0, strict=True)


class ExternalRead(ExternalCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int
    version: int
    created_at: datetime
    updated_at: datetime


def identity(payload):
    return hashlib.sha256(json.dumps([payload.company.casefold(), payload.role.casefold(), payload.job_url],
                                    ensure_ascii=False).encode()).hexdigest()


def commit(db):
    try:
        commit_versioned(db)
    except IntegrityError as error:
        duplicate(db, error)


def duplicate(db, error):
    db.rollback()
    if isinstance(error.orig, UniqueViolation) and error.orig.diag.constraint_name == "uq_external_user_identity":
        raise HTTPException(409, "This role is already in your external tracker") from None
    raise error


def owned(db, user, application_id):
    item = db.scalar(select(ExternalApplication).where(ExternalApplication.id == application_id, ExternalApplication.user_id == user.id))
    if item is None:
        raise HTTPException(404, "External application not found")
    return item


@router.get("", response_model=list[ExternalRead])
def listing(db: DbSession, user: CurrentUser, response: Response,
            limit: Annotated[int, Query(ge=1, le=100)] = 20,
            offset: Annotated[int, Query(ge=0)] = 0, status: ExternalStatus | None = None):
    response.headers["Cache-Control"] = "no-store"
    statement = select(ExternalApplication).where(ExternalApplication.user_id == user.id)
    if status:
        statement = statement.where(ExternalApplication.status == status)
    return list(db.scalars(statement.order_by(ExternalApplication.id.desc()).limit(limit).offset(offset)))


@router.post("", status_code=201, response_model=ExternalRead)
def create(payload: ExternalCreate, db: DbSession, user: CurrentUser, response: Response,
           idempotency_key: IdempotencyKey = None):
    response.headers["Cache-Control"] = "no-store"
    record, replay = reserve(db, user.id, "external.create", idempotency_key, payload.model_dump(mode="json"))
    if replay is not None:
        return replay
    item = ExternalApplication(user_id=user.id, identity=identity(payload), **payload.model_dump())
    db.add(item)
    try:
        db.flush()
    except IntegrityError as error:
        duplicate(db, error)
    snapshot = ExternalRead.model_validate(item).model_dump(mode="json")
    if record is not None:
        record.response_body = snapshot
    commit(db)
    return keyed_response(snapshot, replayed=False) if record is not None else snapshot


@router.get("/{application_id}", response_model=ExternalRead)
def detail(application_id: int, db: DbSession, user: CurrentUser, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return owned(db, user, application_id)


@router.put("/{application_id}", response_model=ExternalRead)
def update(application_id: int, payload: ExternalUpdate, db: DbSession, user: CurrentUser, response: Response):
    response.headers["Cache-Control"] = "no-store"
    item = owned(db, user, application_id)
    require_version(item, payload.version)
    for key, value in payload.model_dump(exclude={"version", "source", "submission_detected"}).items():
        setattr(item, key, value)
    item.identity = identity(payload)
    item.version += 1
    item.updated_at = datetime.now(timezone.utc)
    commit(db)
    return item


@router.delete("/{application_id}", status_code=204)
def remove(application_id: int, db: DbSession, user: CurrentUser,
           version: Annotated[int, Query(gt=0)]):
    item = owned(db, user, application_id)
    require_version(item, version)
    db.delete(item)
    commit_versioned(db)
    return Response(status_code=204, headers={"Cache-Control": "no-store"})
