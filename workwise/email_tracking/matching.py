"""Explainable owner-scoped candidates, with no automatic state changes."""
import re

from sqlalchemy import func, or_, select

from workwise.db.models import EmailImport, ExternalApplication


def normalized(value):
    return " ".join(re.findall(r"\w+", (value or "").casefold()))


def candidates(db, email, search=""):
    previous = []
    links = []
    if email.thread_keys:
        links.append(EmailImport.message_key.in_(email.thread_keys))
    if email.application_reference:
        links.append(func.lower(EmailImport.application_reference) == email.application_reference.casefold())
    if links:
        previous = list(db.scalars(select(EmailImport).where(
            EmailImport.user_id == email.user_id, EmailImport.state == "confirmed",
            EmailImport.application_id.is_not(None), or_(*links),
        ).order_by(EmailImport.id.desc()).limit(50)))
    linked = {}
    for item in previous:
        if item.message_key in email.thread_keys:
            linked[item.application_id] = "Reply to a previously confirmed email"
        elif (normalized(item.extracted_company) and normalized(item.extracted_company) == normalized(email.extracted_company)
              and item.application_reference.casefold() == email.application_reference.casefold()):
            linked[item.application_id] = "Application reference and company match a confirmed email"

    criteria = []
    if search:
        criteria.extend([ExternalApplication.company.icontains(search, autoescape=True),
                         ExternalApplication.role.icontains(search, autoescape=True),
                         ExternalApplication.job_url.icontains(search, autoescape=True)])
    else:
        if email.extracted_company:
            criteria.append(func.lower(ExternalApplication.company) == email.extracted_company.casefold())
        if email.extracted_role:
            criteria.append(func.lower(ExternalApplication.role) == email.extracted_role.casefold())
        if email.job_urls:
            criteria.append(ExternalApplication.job_url.in_(email.job_urls))
        if linked:
            criteria.append(ExternalApplication.id.in_(linked))
    if not criteria:
        return [], False
    rows = list(db.scalars(select(ExternalApplication).where(
        ExternalApplication.user_id == email.user_id, or_(*criteria),
    ).order_by(ExternalApplication.id.desc()).limit(51)))
    ranked = []
    for item in rows:
        reasons = []
        company = bool(email.extracted_company) and normalized(item.company) == normalized(email.extracted_company)
        role = bool(email.extracted_role) and normalized(item.role) == normalized(email.extracted_role)
        explicit_conflict = (bool(email.extracted_company) and not company) or (bool(email.extracted_role) and not role)
        strong = False
        if item.id in linked:
            reasons.append(linked[item.id])
            strong = not explicit_conflict
        if item.job_url in email.job_urls:
            reasons.append("Job URL matches")
            strong = strong or not explicit_conflict
        if company:
            reasons.append("Company matches")
        if role:
            reasons.append("Role matches")
        strong = strong or (company and role)
        if explicit_conflict and (item.id in linked or item.job_url in email.job_urls):
            reasons.append("Some extracted company/role details differ; verify the target carefully")
        if not reasons:
            reasons.append("Manual search result; verify company and role")
        ranked.append((item, reasons, strong))
    ranked.sort(key=lambda row: (row[2], len(row[1]), row[0].id), reverse=True)
    return ranked[:20], len(rows) > 20


def review_warnings(email, application):
    warnings = []
    if email.sent_at is None:
        warnings.append("The email date is unknown. Check its timing in the original message.")
    elif email.sent_at < application.updated_at:
        warnings.append("This email predates the latest tracker revision. Check for newer updates.")
    if email.suggested_status is None:
        warnings.append("Select a status yourself; the extraction is uncertain.")
    if email.sent_at is None and application.last_email_at is not None:
        warnings.append("A dated email is already confirmed. This undated email can only keep the current status.")
    elif email.sent_at and application.last_email_at and email.sent_at <= application.last_email_at:
        warnings.append("An email at this or a later time is already confirmed. This email can only keep the current status.")
    return warnings


def status_blocked(email, application):
    return application.last_email_at is not None and (email.sent_at is None or email.sent_at <= application.last_email_at)


def requires_acknowledgement(email, application, status):
    stages = {"saved": 0, "applied": 1, "assessment": 2, "interview": 3, "offer": 4}
    if status == application.status:
        return False
    return (email.sent_at is None or email.sent_at < application.updated_at
            or application.status in {"offer", "rejected", "withdrawn"}
            or stages.get(status, 5) < stages.get(application.status, 0))
