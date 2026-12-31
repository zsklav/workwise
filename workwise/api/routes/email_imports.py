"""Selected .eml imports, private previews and explicit optimistic confirmation."""
from dataclasses import asdict
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from starlette.concurrency import run_in_threadpool

from workwise.api.concurrency import commit_versioned, require_version
from workwise.api.dependencies import DbSession
from workwise.api.routes.external import ExternalRead, ExternalStatus, owned as owned_application
from workwise.core.security import CurrentUser
from workwise.db.models import EmailImport
from workwise.email_tracking.matching import candidates, requires_acknowledgement, review_warnings, status_blocked
from workwise.email_tracking.parsing import InvalidEmail, MAX_BYTES, parse_email

router = APIRouter(prefix="/email-imports", tags=["email imports"])
ImportState = Literal["pending", "confirmed", "dismissed"]


class EmailRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    version: int
    subject: str
    sender: str
    sent_at: datetime | None
    preview: str
    extracted_company: str | None
    extracted_role: str | None
    application_reference: str | None
    suggested_status: ExternalStatus | None
    warnings: list[str]
    state: ImportState
    application_id: int | None
    before_status: str | None
    confirmed_status: str | None
    application_version: int | None
    reviewed_at: datetime | None
    created_at: datetime


class CandidateRead(BaseModel):
    application: ExternalRead
    reasons: list[str]
    warnings: list[str]
    status_update_blocked: bool


class ReviewRead(BaseModel):
    email: EmailRead
    candidates: list[CandidateRead]
    recommended_application_id: int | None
    more_candidates: bool


class Revision(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    version: int = Field(gt=0, strict=True)


class Confirmation(Revision):
    application_id: int = Field(gt=0, strict=True)
    application_version: int = Field(gt=0, strict=True)
    status: ExternalStatus
    acknowledge_conflict: bool = Field(default=False, strict=True)


def owned(db, user_id, import_id):
    item = db.scalar(select(EmailImport).where(EmailImport.id == import_id, EmailImport.user_id == user_id))
    if item is None:
        raise HTTPException(404, "Email import not found")
    return item


def save_import(db, user_id, data):
    try:
        parsed = parse_email(data)
    except InvalidEmail as error:
        raise HTTPException(422, str(error)) from None
    # The unique receipt handles concurrent uploads and retry after an uncertain response.
    db.execute(text("SET LOCAL lock_timeout = '5s'"))
    row_id = db.scalar(insert(EmailImport).values(user_id=user_id, **asdict(parsed)).on_conflict_do_nothing(
        constraint="uq_email_import_owner_fingerprint").returning(EmailImport.id))
    item = db.scalar(select(EmailImport).where(EmailImport.user_id == user_id, EmailImport.fingerprint == parsed.fingerprint))
    db.commit()
    return EmailRead.model_validate(item), row_id is None


@router.post("", status_code=201, response_model=EmailRead,
             openapi_extra={"requestBody": {"required": True, "content": {"message/rfc822": {"schema": {"type": "string", "format": "binary"}}}}})
async def upload(request: Request, db: DbSession, user: CurrentUser, response: Response):
    if request.headers.get("content-type", "").split(";")[0].strip().lower() not in {"message/rfc822", "application/octet-stream"}:
        raise HTTPException(415, "Send the selected .eml bytes as message/rfc822.")
    length = request.headers.get("content-length")
    if length:
        try:
            if int(length) > MAX_BYTES:
                raise HTTPException(413, "Email files must be at most 256 KiB.")
            if int(length) < 0:
                raise ValueError
        except ValueError:
            raise HTTPException(400, "Invalid Content-Length header") from None
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "Email files must be at most 256 KiB.")
        data.extend(chunk)
    item, duplicate = await run_in_threadpool(save_import, db, user.id, bytes(data))
    response.status_code = 200 if duplicate else 201
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Import-Duplicate"] = str(duplicate).lower()
    return item


@router.get("", response_model=list[EmailRead])
def listing(db: DbSession, user: CurrentUser, response: Response,
            state: ImportState | None = None,
            limit: Annotated[int, Query(ge=1, le=50)] = 20,
            offset: Annotated[int, Query(ge=0)] = 0):
    response.headers["Cache-Control"] = "no-store"
    statement = select(EmailImport).where(EmailImport.user_id == user.id)
    if state:
        statement = statement.where(EmailImport.state == state)
    return list(db.scalars(statement.order_by(EmailImport.id.desc()).limit(limit).offset(offset)))


@router.get("/{import_id}", response_model=ReviewRead)
def review(import_id: int, db: DbSession, user: CurrentUser, response: Response,
           search: Annotated[str, Query(max_length=100)] = ""):
    response.headers["Cache-Control"] = "no-store"
    email = owned(db, user.id, import_id)
    matches, more = candidates(db, email, search.strip())
    recommended = [row.id for row, _, strong in matches if strong]
    return ReviewRead(email=EmailRead.model_validate(email), more_candidates=more,
        recommended_application_id=recommended[0] if len(recommended) == 1 else None,
        candidates=[CandidateRead(application=ExternalRead.model_validate(row), reasons=reasons,
            warnings=review_warnings(email, row), status_update_blocked=status_blocked(email, row))
            for row, reasons, _ in matches])


@router.post("/{import_id}/confirm", response_model=EmailRead)
def confirm(import_id: int, payload: Confirmation, db: DbSession, user: CurrentUser, response: Response):
    response.headers["Cache-Control"] = "no-store"
    email = owned(db, user.id, import_id)
    request = payload.model_dump()
    if email.state == "confirmed":
        if email.confirmed_request == request:
            return email
        raise HTTPException(409, "This email was already confirmed with a different review.")
    if email.state != "pending":
        raise HTTPException(409, "This import is no longer awaiting review.")
    require_version(email, payload.version)
    application = owned_application(db, user, payload.application_id)
    require_version(application, payload.application_version)
    if payload.status != application.status and status_blocked(email, application):
        raise HTTPException(409, "A dated email at this or a later time is already confirmed. Keep the current status to link this email without rolling it back.")
    if requires_acknowledgement(email, application, payload.status) and not payload.acknowledge_conflict:
        raise HTTPException(422, "Review the timing/status warning and explicitly acknowledge it before confirming.")
    now = datetime.now(timezone.utc)
    email.before_status = application.status
    application.status = payload.status
    application.version += 1
    application.updated_at = now
    if email.sent_at and (application.last_email_at is None or email.sent_at > application.last_email_at):
        application.last_email_at = email.sent_at
    email.state = "confirmed"
    email.version += 1
    email.application_id = application.id
    email.confirmed_status = application.status
    email.application_version = application.version
    email.confirmed_request = request
    email.reviewed_at = now
    # Both versioned rows commit or roll back together. A replay never advances either again.
    commit_versioned(db)
    return email


@router.post("/{import_id}/dismiss", response_model=EmailRead)
def dismiss(import_id: int, payload: Revision, db: DbSession, user: CurrentUser, response: Response):
    response.headers["Cache-Control"] = "no-store"
    email = owned(db, user.id, import_id)
    require_version(email, payload.version)
    if email.state != "pending":
        raise HTTPException(409, "Only pending imports can be dismissed.")
    email.state = "dismissed"
    email.version += 1
    email.reviewed_at = datetime.now(timezone.utc)
    commit_versioned(db)
    return email


@router.delete("/{import_id}", status_code=204)
def remove(import_id: int, db: DbSession, user: CurrentUser,
           version: Annotated[int, Query(gt=0)]):
    email = owned(db, user.id, import_id)
    require_version(email, version)
    db.delete(email)
    commit_versioned(db)
    return Response(status_code=204, headers={"Cache-Control": "no-store"})
