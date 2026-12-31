"""Bounded .eml extraction. Email text is evidence to review, never authority."""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from email import policy
from email.errors import MessageError
from email.parser import BytesParser
from email.utils import parsedate_to_datetime
import hashlib
from html.parser import HTMLParser
import re

from workwise.core.job_urls import canonical_url

MAX_BYTES = 256 * 1024
MAX_PARTS = 64
MAX_TEXT = 16000
MAX_PREVIEW = 6000
MAX_HEADERS = 100


class InvalidEmail(ValueError):
    """Public-safe parser error, without the message's content."""


class TextHTML(HTMLParser):
    """Extract text/anchor metadata only; never render HTML or load resources."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.text = []
        self.links = []
        self.stack = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        style = re.sub(r"\s+", "", attributes.get("style", "") or "").lower()
        hidden = tag in {"script", "style", "head", "iframe", "object", "blockquote", "template"}
        hidden = hidden or "hidden" in attributes or attributes.get("aria-hidden") == "true"
        hidden = hidden or "display:none" in style or "visibility:hidden" in style
        blocked = hidden or (self.stack and self.stack[-1][1])
        if tag not in {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}:
            self.stack.append((tag, bool(blocked)))
        if blocked:
            return
        if tag in {"p", "div", "br", "tr", "li", "h1", "h2", "h3"}:
            self.text.append("\n")
        if tag == "a" and attributes.get("href") and len(self.links) < 20:
            self.links.append(attributes["href"])

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index][0] == tag:
                del self.stack[index:]
                break
        if tag in {"p", "div", "tr", "li"} and not (self.stack and self.stack[-1][1]):
            self.text.append("\n")

    def handle_data(self, data):
        if not self.stack or not self.stack[-1][1]:
            self.text.append(data)


@dataclass
class ParsedEmail:
    fingerprint: str
    subject: str
    sender: str
    message_key: str | None
    thread_keys: list[str]
    sent_at: datetime | None
    preview: str
    extracted_company: str | None
    extracted_role: str | None
    application_reference: str | None
    job_urls: list[str]
    suggested_status: str | None
    warnings: list[str]


def clean(value, limit):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", str(value)).strip()[:limit]


def key(value):
    return hashlib.sha256(value.strip().encode()).hexdigest()


def message_keys(value):
    return [key(item) for item in re.findall(r"<[^<>\s]{1,500}>", value)[:30]]


def current_text(value):
    lines = []
    for line in value.splitlines():
        if re.match(r"(?i)^\s*(?:on .{5,200} wrote:|[-_]{2,}\s*(?:original|forwarded) message)", line):
            break
        if not line.lstrip().startswith(">"):
            lines.append(line)
    return clean("\n".join(lines), MAX_TEXT)


def label(text, names):
    match = re.search(rf"(?im)^\s*(?:{names})\s*:\s*([^\n]{{1,200}})$", text)
    return " ".join(match[1].split()) if match else None


def extract_labels(text):
    company = label(text, "company|employer")
    role = label(text, "role|position|job title")
    # Intentionally narrow templates. Generic words/company domains are not identities.
    match = re.search(r"(?i)(?:applying|application) (?:to|for) (?:the )?([^\n.!?]{2,160}?)"
                      r"(?: position| role)? at ([^\n.!?]{2,160})(?:[.!?\n]|$)", text)
    if match:
        role = role or match[1].strip()
        company = company or match[2].strip()
    reference = label(text, "application (?:reference|id|number)|reference")
    return company, role, reference[:120] if reference else None


def status_suggestion(text):
    patterns = {
        "rejected": r"\b(?:not (?:be )?(?:moving|proceeding) forward|application (?:was |has been )?(?:unsuccessful|rejected)|not been selected|unable to offer you)\b",
        "interview": r"\b(?:invite you (?:to|for) (?:an? )?interview|interview invitation|(?:schedule|scheduled|arrange) (?:an? |your )?interview)\b",
        "assessment": r"\b(?:(?:complete|take) (?:the |an? |your )?(?:online |coding )?(?:assessment|test)|assessment invitation)\b",
        "offer": r"\b(?:(?:pleased|delighted|happy) to (?:offer|extend)|(?:job|employment) offer(?: for|:)|offer letter)\b",
        "withdrawn": r"\b(?:application (?:has been |was )?withdrawn|withdrawal (?:is )?confirmed)\b",
        "applied": r"\b(?:thank you for (?:applying|your application)|application (?:has been |was )?(?:received|submitted))\b",
    }
    found = {status for status, pattern in patterns.items() if re.search(pattern, text, re.I)}
    # Confirmation boilerplate can appear in a later message. Conflicting later states need review.
    later = found - {"applied"}
    if len(later) > 1:
        return None
    if re.search(r"\b(?:not|never|cannot|can't|no longer|do not|don't)\b.{0,45}\b(?:interview|assessment|offer)\b", text, re.I) and not found.intersection({"rejected", "withdrawn"}):
        return None
    return next(iter(later or found), None)


def parse_email(data: bytes) -> ParsedEmail:
    if not data or len(data) > MAX_BYTES or b"\x00" in data:
        raise InvalidEmail("Choose a nonempty .eml message up to 256 KiB.")
    if len(re.findall(rb"(?im)^Content-Type:", data)) > MAX_PARTS:
        raise InvalidEmail("This email has too many MIME parts.")
    try:
        message = BytesParser(policy=policy.default.clone(raise_on_defect=True)).parsebytes(data)
        if not message.get("From") or not message.get("Subject"):
            raise InvalidEmail("The .eml must contain From and Subject headers.")
        if len(message.items()) > MAX_HEADERS or any(len(str(value)) > 4096 for _, value in message.items()):
            raise InvalidEmail("This email has oversized headers.")
        subject = clean(message["Subject"], 500)
        sender = clean(message["From"], 320)
        warnings = []
        texts = {"text/plain": [], "text/html": []}
        stack = [(message, 0)]
        parts = 0
        while stack:
            part, depth = stack.pop()
            parts += 1
            if parts > MAX_PARTS or depth > 10:
                raise InvalidEmail("This email's MIME structure is too complex.")
            if part.get_content_disposition() == "attachment" or part.get_filename() or part.get_content_type() == "message/rfc822":
                warnings.append("Attachments and attached messages were ignored.")
                continue
            if part.is_multipart():
                stack.extend((child, depth + 1) for child in reversed(list(part.iter_parts())))
                continue
            kind = part.get_content_type()
            if kind in texts:
                payload = part.get_payload(decode=True)
                if payload:
                    charset = part.get_content_charset() or "utf-8"
                    try:
                        decoded = payload.decode(charset)
                    except (LookupError, UnicodeError):
                        decoded = payload.decode("utf-8", errors="replace")
                        warnings.append("Some text could not be decoded exactly; check the preview.")
                    texts[kind].append(decoded[:MAX_TEXT])
        links = []
        if texts["text/plain"]:
            body = "\n".join(texts["text/plain"])
        elif texts["text/html"]:
            html = TextHTML()
            html.feed("\n".join(texts["text/html"])[:MAX_TEXT])
            body, links = "".join(html.text), html.links
            warnings.append("HTML was converted to plain text; hidden and quoted content was ignored.")
        else:
            raise InvalidEmail("No readable plain-text or HTML message body was found.")
        if len(body) > MAX_PREVIEW:
            warnings.append("The preview is truncated; check the original message if context is missing.")
        body = current_text(body)
        if not body.strip():
            raise InvalidEmail("No readable message text was found.")
        text = subject + "\n" + body[:MAX_PREVIEW]
        company, role, reference = extract_labels(text)
        urls = []
        for url in (links + re.findall(r"https?://[^\s<>\"']{1,2048}", body))[:30]:
            try:
                value = canonical_url(url.rstrip(".,);]"))
                if value not in urls:
                    urls.append(value)
            except ValueError:
                continue
        sent_at = None
        try:
            parsed = parsedate_to_datetime(str(message.get("Date", "")))
            if parsed.tzinfo and datetime(2000, 1, 1, tzinfo=timezone.utc) <= parsed <= datetime.now(timezone.utc) + timedelta(days=1):
                sent_at = parsed.astimezone(timezone.utc)
        except (ValueError, TypeError, OverflowError):
            pass
        if sent_at is None:
            warnings.append("The message has no usable Date header; its place in the timeline is unknown.")
        status = status_suggestion(text)
        if status is None:
            warnings.append("A single status could not be inferred. Choose a status after reading the message.")
        own_keys = message_keys(str(message.get("Message-ID", "")))
        threads = message_keys(str(message.get("In-Reply-To", "")) + " " + str(message.get("References", "")))
        return ParsedEmail(
            fingerprint=hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest(),
            subject=subject, sender=sender, message_key=own_keys[0] if own_keys else None,
            thread_keys=list(dict.fromkeys(threads)), sent_at=sent_at, preview=body[:MAX_PREVIEW],
            extracted_company=company, extracted_role=role, application_reference=reference,
            job_urls=urls[:10], suggested_status=status, warnings=list(dict.fromkeys(warnings)),
        )
    except InvalidEmail:
        raise
    except (ValueError, TypeError, LookupError, RecursionError, IndexError, KeyError, MessageError) as error:
        raise InvalidEmail("This .eml could not be parsed. Export a fresh message and try again.") from error
