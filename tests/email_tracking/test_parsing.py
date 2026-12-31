from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import format_datetime

import pytest

from workwise.email_tracking.parsing import InvalidEmail, MAX_BYTES, parse_email


def email_bytes(body, *, subject="Application update", html=False, date=True):
    mail = EmailMessage()
    mail["From"] = "Fictional Recruiting <careers@example.test>"
    mail["Subject"] = subject
    mail["Message-ID"] = "<example-123@example.test>"
    if date:
        mail["Date"] = format_datetime(datetime.now(timezone.utc) - timedelta(days=1))
    if html:
        mail.set_content(body, subtype="html")
    else:
        mail.set_content(body)
    return mail


@pytest.mark.parametrize(("body", "expected"), [
    ("Thank you for applying.", "applied"),
    ("We invite you to an interview.", "interview"),
    ("Please complete the coding assessment.", "assessment"),
    ("We are pleased to offer you this position.", "offer"),
    ("We are not moving forward with your application.", "rejected"),
    ("Your application has been withdrawn.", "withdrawn"),
    ("We cannot schedule an interview or make an offer yet.", None),
    ("Interview invitation. Your application has been rejected.", None),
    ("There is no update to share.", None),
])
def test_status_extraction_is_a_suggestion_and_conflicting_text_is_uncertain(body, expected):
    assert parse_email(email_bytes(body).as_bytes()).suggested_status == expected


def test_labels_urls_thread_metadata_and_line_ending_deduplication():
    mail = email_bytes("Company: Fictional Northwind Labs\nRole: Backend Intern\nApplication reference: WW-42\n"
                       "Your application has been received.\nhttps://jobs.lever.co/demo/role-123/apply?utm_source=email#thanks")
    mail["In-Reply-To"] = "<parent@example.test>"
    mail["References"] = "<parent@example.test> <root@example.test>"
    raw = mail.as_bytes()
    parsed = parse_email(raw)
    assert (parsed.extracted_company, parsed.extracted_role, parsed.application_reference) == ("Fictional Northwind Labs", "Backend Intern", "WW-42")
    assert parsed.job_urls == ["https://jobs.lever.co/demo/role-123"]
    assert len(parsed.thread_keys) == 2 and len(parsed.message_key) == 64
    assert parsed.fingerprint == parse_email(raw.replace(b"\n", b"\r\n")).fingerprint


def test_common_confirmation_template_extracts_role_and_company():
    parsed = parse_email(email_bytes("Thank you for applying for the Backend Intern position at Fictional Northwind Labs.").as_bytes())
    assert parsed.extracted_company == "Fictional Northwind Labs"
    assert parsed.extracted_role == "Backend Intern"


def test_html_is_plain_text_and_hidden_scripts_quotes_and_attachment_bodies_are_ignored():
    mail = email_bytes('<script>Your application has been rejected.</script>'
                       '<div hidden>Your application has been withdrawn.</div>'
                       '<div style="display: none">We are pleased to offer you a position.</div>'
                       '<p>Company: Demo Studio</p><p>Role: Backend Intern</p>'
                       '<p>We invite you to an interview.</p>'
                       '<blockquote>Your application has been rejected.</blockquote>'
                       '<img src="https://tracking.example.test/open">'
                       '<a href="javascript:alert(1)">Details</a>', html=True)
    mail.add_attachment(b"Your application has been withdrawn.", maintype="text", subtype="plain", filename="private.txt")
    parsed = parse_email(mail.as_bytes())
    assert parsed.suggested_status == "interview"
    assert "rejected" not in parsed.preview and "withdrawn" not in parsed.preview
    assert "<script>" not in parsed.preview and parsed.job_urls == []
    assert any("Attachments" in warning for warning in parsed.warnings)


def test_plain_text_is_preferred_over_html_and_quoted_reply_is_not_a_new_status():
    mail = email_bytes("We invite you to an interview.\nOn Tuesday someone wrote:\nYour application has been rejected.")
    mail.add_alternative("<p>Your application has been withdrawn.</p>", subtype="html")
    assert parse_email(mail.as_bytes()).suggested_status == "interview"


@pytest.mark.parametrize("raw", [b"", b"not an email", b"Subject: only a subject\n\nmessage", b"\x00bad", b"x" * (MAX_BYTES + 1)],
                         ids=["empty", "plain-file", "missing-headers", "nul-byte", "oversized"])
def test_invalid_or_oversized_email_raises_a_public_safe_error(raw):
    with pytest.raises(InvalidEmail):
        parse_email(raw)


def test_preview_is_bounded_and_undated_or_future_mail_does_not_claim_a_trusted_time():
    mail = email_bytes("Company: Demo\nRole: Backend\n" + "private text " * 1000, date=False)
    parsed = parse_email(mail.as_bytes())
    assert len(parsed.preview) == 6000 and parsed.sent_at is None
    assert any("truncated" in warning for warning in parsed.warnings)
    mail["Date"] = "Fri, 01 Jan 2100 12:00:00 +0000"
    assert parse_email(mail.as_bytes()).sent_at is None


def test_malformed_multipart_and_deep_mime_do_not_fall_back_to_untrusted_attachments():
    malformed = b"From: a@example.test\nSubject: Test\nContent-Type: multipart/mixed; boundary=missing\n\nprivate"
    with pytest.raises(InvalidEmail):
        parse_email(malformed)
    mail = email_bytes("Body")
    for _ in range(12):
        parent = EmailMessage()
        parent["From"] = "a@example.test"
        parent["Subject"] = "Nested"
        parent.make_mixed()
        parent.attach(mail)
        mail = parent
    with pytest.raises(InvalidEmail):
        parse_email(mail.as_bytes())
