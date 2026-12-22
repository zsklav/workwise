from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator

JobType = Literal["full_time", "part_time", "contract", "internship"]
MAX_SALARY = 100_000_000


class JobCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1)
    company_id: int = Field(gt=0, strict=True)
    location: str = Field(min_length=1)
    description: str | None = None
    salary_min: int | None = Field(default=None, ge=0, le=MAX_SALARY, strict=True)
    salary_max: int | None = Field(default=None, ge=0, le=MAX_SALARY, strict=True)
    remote: bool = Field(default=False, strict=True)
    job_type: JobType | None = None

    @model_validator(mode="after")
    def check_salary_range(self):
        if self.salary_min is not None and self.salary_max is not None and self.salary_max < self.salary_min:
            raise ValueError("salary_max must not be below salary_min")
        return self


class JobRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    version: int
    title: str
    company_id: int
    company: str
    location: str
    description: str | None = None
    salary_min: int | None = None
    salary_max: int | None = None
    remote: bool = False
    job_type: JobType | None = None


class JobFeedRead(BaseModel):
    items: list[JobRead]
    next_after_id: int | None = Field(
        default=None,
        description="Pass this last returned job ID as after_id for the next page; null means the end.",
    )


class JobReplace(JobCreate):
    version: int = Field(gt=0, strict=True, description="Version returned by the last job read.")


class JobUpdate(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={"examples": [{"version": 1, "title": "Python Developer"}]},
    )

    version: int = Field(gt=0, strict=True, description="Version returned by the last job read.")
    title: str | None = Field(
        default=None, min_length=1, description="May be omitted; explicit null is rejected."
    )
    company_id: int | None = Field(
        default=None, gt=0, strict=True, description="May be omitted; explicit null is rejected."
    )
    location: str | None = Field(
        default=None, min_length=1, description="May be omitted; explicit null is rejected."
    )
    description: str | None = None
    salary_min: int | None = Field(default=None, ge=0, le=MAX_SALARY, strict=True)
    salary_max: int | None = Field(default=None, ge=0, le=MAX_SALARY, strict=True)
    remote: bool = Field(default=False, strict=True, description="May be omitted; explicit null is rejected.")
    job_type: JobType | None = None

    @field_validator("title", "company_id", "location", "remote")
    @classmethod
    def reject_null_for_required_fields(cls, value: str | int | None) -> str | int:
        # Omitted defaults are not validated; explicitly supplied nulls are.
        if value is None:
            raise ValueError("Field must not be null")
        return value


class CompanyCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200, pattern=r"\S")
    description: str | None = None


class CompanyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    version: int
    name: str
    description: str | None = None


class CompanyReplace(CompanyCreate):
    version: int = Field(gt=0, strict=True, description="Version returned by the last company read.")


class CompanyUpdate(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={"examples": [{"version": 1, "name": "WorkWise Labs"}]},
    )

    version: int = Field(gt=0, strict=True, description="Version returned by the last company read.")
    name: str | None = Field(
        default=None, min_length=1, max_length=200, pattern=r"\S",
        description="May be omitted; explicit null is rejected.",
    )
    description: str | None = None

    @field_validator("name")
    @classmethod
    def reject_null_name(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Name must not be null")
        return value


EMAIL_PATTERN = r"^[^@\s]{1,64}@[^@\s]{1,185}\.[^@\s]{2,}$"


def normalize_email(value):
    return value.strip().lower() if isinstance(value, str) else value


class UserSignup(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)

    username: str = Field(min_length=3, max_length=50, pattern=r"^[a-z0-9_]+$")
    password: SecretStr = Field(min_length=15, max_length=128)
    email: str | None = Field(default=None, max_length=254, pattern=EMAIL_PATTERN)

    _normalize_email = field_validator("email", mode="before")(normalize_email)

    @field_validator("username", mode="before")
    @classmethod
    def normalize_username(cls, value):
        return value.strip().lower() if isinstance(value, str) else value


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    role: Literal["member", "admin"]
    is_active: bool
    email: str | None = None


class EmailChange(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)

    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    password: SecretStr = Field(min_length=1, max_length=128, description="Current password")

    _normalize_email = field_validator("email", mode="before")(normalize_email)


class PasswordResetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)

    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)

    _normalize_email = field_validator("email", mode="before")(normalize_email)


class PasswordResetConfirm(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)

    token: SecretStr = Field(min_length=20, max_length=200)
    new_password: SecretStr = Field(min_length=15, max_length=128)


class ResumeRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    size_bytes: int
    sha256: str
    uploaded_at: datetime


class TokenRead(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    refresh_token: str
    refresh_expires_in: int


class RefreshRequest(BaseModel):
    model_config = ConfigDict(extra="forbid",hide_input_in_errors=True)
    refresh_token: SecretStr = Field(min_length=64,max_length=64)

    @field_validator("refresh_token")
    @classmethod
    def valid_refresh_token(cls,value):
        import re
        if not re.fullmatch(r"[A-Za-z0-9_-]{64}",value.get_secret_value()):
            raise ValueError("Invalid refresh token format")
        return value


ApplicationStatus = Literal["applied", "shortlisted", "rejected", "hired"]


class ApplicationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    cover_letter: str | None = Field(default=None, max_length=4000)


class ApplicationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    job_id: int
    applicant_id: int
    cover_letter: str | None
    status: ApplicationStatus
    version: int
    created_at: datetime
    updated_at: datetime


class ApplicationReview(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int = Field(gt=0, strict=True)
    status: Literal["shortlisted", "rejected", "hired"]


class ApplicationSummaryRead(ApplicationRead):
    job_title: str
    company: str
    applicant_username: str
    job_deleted: bool
