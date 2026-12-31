from datetime import date, datetime
from uuid import UUID

from sqlalchemy import Boolean, CheckConstraint, Date, DateTime, ForeignKey, Identity, Index, Integer, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class OutboxEvent(Base):
    __tablename__ = "outbox_events"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    trace_context: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        Index("ix_outbox_pending", "created_at", postgresql_where=text("published_at IS NULL")),
    )


class Job(Base):
    __tablename__ = "jobs"
    __table_args__ = (
        CheckConstraint("version > 0", name="ck_jobs_version_positive"),
        CheckConstraint("salary_min >= 0 AND salary_max >= 0", name="ck_jobs_salary_nonnegative"),
        CheckConstraint("salary_min IS NULL OR salary_max IS NULL OR salary_max >= salary_min", name="ck_jobs_salary_range"),
        CheckConstraint("job_type IN ('full_time', 'part_time', 'contract', 'internship')", name="ck_jobs_job_type"),
        Index("ix_jobs_company_id_id", "company_id", "id"),
    )

    id: Mapped[int] = mapped_column(
        Integer,
        Identity(always=True),
        primary_key=True,
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    company_id: Mapped[int] = mapped_column(
        ForeignKey("companies.id", name="fk_jobs_company_id_companies", ondelete="RESTRICT"),
        nullable=False,
    )
    employer: Mapped["Company"] = relationship(lazy="joined")
    location: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    salary_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    salary_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    remote: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    job_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    __mapper_args__ = {"version_id_col": version}

    @property
    def company(self) -> str:
        return self.employer.name


class Company(Base):
    __tablename__ = "companies"
    __table_args__ = (
        UniqueConstraint("name", name="uq_companies_name"),
        CheckConstraint("length(btrim(name)) > 0", name="ck_companies_name_not_blank"),
        CheckConstraint("version > 0", name="ck_companies_version_positive"),
    )

    id: Mapped[int] = mapped_column(
        Integer, Identity(always=True), primary_key=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    owner_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", name="fk_companies_owner_id_users", ondelete="RESTRICT"),
        nullable=True, index=True,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    __mapper_args__ = {"version_id_col": version}


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("username", name="uq_users_username"),
        CheckConstraint("username ~ '^[a-z0-9_]{3,50}$'", name="ck_users_username"),
        CheckConstraint("role IN ('member', 'admin')", name="ck_users_role"),
        CheckConstraint("token_version > 0", name="ck_users_token_version_positive"),
        UniqueConstraint("email", name="uq_users_email"),
        CheckConstraint("email = lower(email)", name="ck_users_email_lowercase"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    username: Mapped[str] = mapped_column(String(50), nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, server_default=text("'member'"))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", name="fk_reset_user", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class UserResume(Base):
    __tablename__ = "user_resumes"
    __table_args__ = (CheckConstraint("size_bytes > 0", name="ck_resume_size_positive"),)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", name="fk_resume_user", ondelete="CASCADE"), primary_key=True)
    storage_key: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class RefreshToken(Base):
    __tablename__ = "auth_refresh_tokens"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", name="fk_refresh_user", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    token_version: Mapped[int] = mapped_column(Integer, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AuthRateLimit(Base):
    __tablename__ = "auth_rate_limits"
    __table_args__ = (CheckConstraint("attempts > 0", name="ck_auth_rate_attempts_positive"),)
    bucket_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False)
    window_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)


class IdempotencyRecord(Base):
    __tablename__ = "idempotency_records"
    __table_args__ = (UniqueConstraint("user_id", "scope", "key_hash", name="uq_idempotency_actor_scope_key"),)
    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", name="fk_idempotency_user", ondelete="CASCADE"))
    scope: Mapped[str] = mapped_column(String(100), nullable=False)
    key_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    response_body: Mapped[dict | None] = mapped_column(JSONB)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)


class JobApplication(Base):
    __tablename__ = "job_applications"
    __table_args__ = (
        UniqueConstraint("job_id", "applicant_id", name="uq_application_job_applicant"),
        CheckConstraint("status IN ('applied', 'shortlisted', 'rejected', 'hired')", name="ck_application_status"),
        CheckConstraint("version > 0", name="ck_application_version_positive"),
        CheckConstraint("cover_letter IS NULL OR length(cover_letter) <= 4000", name="ck_application_cover_length"),
        Index("ix_applications_applicant_id_id", "applicant_id", "id"),
        Index("ix_applications_job_id_id", "job_id", "id"),
    )
    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    job_id: Mapped[int] = mapped_column(ForeignKey("jobs.id", name="fk_application_job", ondelete="RESTRICT"))
    applicant_id: Mapped[int] = mapped_column(ForeignKey("users.id", name="fk_application_user", ondelete="RESTRICT"))
    cover_letter: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default=text("'applied'"))
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=text("now()"))
    job: Mapped[Job] = relationship(lazy="joined")
    __mapper_args__ = {"version_id_col": version}


class ExternalApplication(Base):
    """Applicant-owned notes about off-platform roles, never employer-owned records."""
    __tablename__ = "external_applications"
    __table_args__ = (
        UniqueConstraint("user_id", "identity", name="uq_external_user_identity"),
        CheckConstraint("status IN ('saved','applied','assessment','interview','offer','rejected','withdrawn')", name="ck_external_status"),
        CheckConstraint("source IN ('browser_capture','manual')", name="ck_external_source"),
        CheckConstraint("version > 0", name="ck_external_version_positive"),
        CheckConstraint("length(btrim(company)) > 0 AND length(btrim(role)) > 0", name="ck_external_labels"),
        Index("ix_external_user_id_id", "user_id", "id"),
    )
    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", name="fk_external_user", ondelete="CASCADE"))
    identity: Mapped[str] = mapped_column(String(64), nullable=False)
    company: Mapped[str] = mapped_column(String(200), nullable=False)
    role: Mapped[str] = mapped_column(String(200), nullable=False)
    location: Mapped[str | None] = mapped_column(String(200))
    job_url: Mapped[str] = mapped_column(String(2048), nullable=False)
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    submission_detected: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default=text("'saved'"))
    applied_on: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(Text)
    last_email_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=text("now()"))
    __mapper_args__ = {"version_id_col": version}


class EmailImport(Base):
    """Private receipt, bounded preview and immutable-on-confirmation review evidence."""
    __tablename__ = "email_imports"
    __table_args__ = (
        UniqueConstraint("user_id", "fingerprint", name="uq_email_import_owner_fingerprint"),
        CheckConstraint("state IN ('pending','confirmed','dismissed')", name="ck_email_import_state"),
        CheckConstraint("version > 0", name="ck_email_import_version_positive"),
        CheckConstraint("suggested_status IS NULL OR suggested_status IN ('saved','applied','assessment','interview','offer','rejected','withdrawn')", name="ck_email_import_suggested_status"),
        CheckConstraint("length(preview) <= 6000", name="ck_email_import_preview_length"),
        Index("ix_email_import_owner_id", "user_id", "id"),
        Index("ix_email_import_owner_message", "user_id", "message_key"),
    )
    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", name="fk_email_import_user", ondelete="CASCADE"))
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    subject: Mapped[str] = mapped_column(String(500), nullable=False)
    sender: Mapped[str] = mapped_column(String(320), nullable=False)
    message_key: Mapped[str | None] = mapped_column(String(64))
    thread_keys: Mapped[list] = mapped_column(JSONB, nullable=False)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    preview: Mapped[str] = mapped_column(Text, nullable=False)
    extracted_company: Mapped[str | None] = mapped_column(String(200))
    extracted_role: Mapped[str | None] = mapped_column(String(200))
    application_reference: Mapped[str | None] = mapped_column(String(120))
    job_urls: Mapped[list] = mapped_column(JSONB, nullable=False)
    suggested_status: Mapped[str | None] = mapped_column(String(20))
    warnings: Mapped[list] = mapped_column(JSONB, nullable=False)
    state: Mapped[str] = mapped_column(String(20), nullable=False, server_default=text("'pending'"))
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    application_id: Mapped[int | None] = mapped_column(ForeignKey("external_applications.id", name="fk_email_import_application", ondelete="SET NULL"))
    before_status: Mapped[str | None] = mapped_column(String(20))
    confirmed_status: Mapped[str | None] = mapped_column(String(20))
    application_version: Mapped[int | None] = mapped_column(Integer)
    confirmed_request: Mapped[dict | None] = mapped_column(JSONB)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=text("now()"))
    __mapper_args__ = {"version_id_col": version}
