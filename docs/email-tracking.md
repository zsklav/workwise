# Email tracking: selected .eml MVP

[Documentation index](README.md) · [Extension and external tracker](extension.md)

Import one exported `.eml` message, review candidate matches to your existing
private external applications, then explicitly confirm the target and status.
Uploading or opening a preview does not change an application's status.

This MVP uses deterministic parsing, not an LLM, and does not connect to a
mailbox. Email sender, Date and message references are unverified source data;
the account owner decides whether an update is appropriate. WorkWise's internal
hiring applications remain employer-reviewed through their existing workflow.

## Try it locally

Start with [local setup](local-setup.md). For an existing Docker installation,
follow the [code/schema upgrade steps](docker-ci.md#commands); migration `0017`
adds private import receipts and a nullable email-time watermark on external
applications. Existing accounts, jobs, tracker notes and versions are preserved.

1. Sign in and open **My applications → External tracker**. Create or capture
   **Fictional Northwind Labs / Backend Intern** if you do not have that role.
2. Under **Updates from your inbox**, choose **Import .eml** and select
   [`application-received.eml`](fixtures/email/application-received.eml).
3. Inspect the plain-text preview, extracted company/role and matching reasons.
   A single strong candidate may be preselected. Company-only or multiple
   equivalent matches require an explicit choice. Search your own company/role
   names if no useful candidate appears.
4. Choose **Applied**, read any timing warning, and tick the review acknowledgement.
   Only **Confirm email update** saves a tracker revision and the review receipt.
5. Import [`interview-invitation.eml`](fixtures/email/interview-invitation.eml),
   review the same role, and confirm **Interview**. The second fixture references
   the first email and has a later Date.
6. Reimport either exact file: its existing receipt opens. Repeating an identical
   confirmation does not apply the change again. Use **Show imports** and the
   **Confirmed** filter to inspect the before/after status.

The fixtures are fictional and do not submit an application, contact an employer
or schedule a real interview. Their dates are fixed demo data; a timestamp older
than the tracker revision displays a warning requiring acknowledgement.

For real use, export the original selected message as `.eml` from your email
client. Only that file is uploaded. If a role is not tracked yet, add it through
**Add application**, then reopen its pending import and search again. This MVP
updates existing external records; it does not invent a company/job from email.

## Processing and matching

```mermaid
sequenceDiagram
    participant UI as External tracker UI
    participant API as FastAPI
    participant DB as Business PostgreSQL
    UI->>API: Selected .eml bytes, authenticated
    API->>API: Bound size, parse MIME and extract plain text
    API->>DB: Insert private pending receipt, or return duplicate
    UI->>API: Open review / search own tracked roles
    API->>DB: Owner-scoped candidates and current versions
    API-->>UI: Preview, reasons, warnings and suggestions
    UI->>API: Explicit target, status, acknowledgement and both versions
    API->>DB: Update application + confirmed receipt in one transaction
    API-->>UI: Saved review; refresh tracker
```

Matching considers an exact canonical job URL, extracted company plus role,
or a previously confirmed email thread/reference mapping. A reference-only
mapping also requires the same extracted company. Subject/sender domain alone
does not identify an application. Explicitly differing extracted labels reduce
confidence in thread/URL candidates; the UI never treats a match as employer
verification. Company-only matches do not pick one of several roles.

Candidate queries always include the current user, inspect a bounded shortlist
and return at most 20 results. Manual company/role/job-URL search treats `%` and
`_` as literal text. Listing URLs distinguish the same title at the same company;
search a unique URL fragment when automatic extraction misses an older listing.
No import can update another account's record, including through an admin login.

## Correctness and timing

- A per-owner unique fingerprint deduplicates identical exported bytes, allowing
  CRLF/LF line-ending differences. Forwarding, changed headers or re-exported
  MIME may produce a new receipt; this is not universal semantic email deduplication.
- Confirmation supplies the current import and application versions. Concurrent
  manual edits, competing reviews and dismissed imports cannot silently overwrite
  the previewed state. On 409, load a fresh preview and acknowledge it again.
- Each newly confirmed import advances the application revision once, even if
  keeping its current status. The receipt records before/after status, resulting
  version and server review time. Exact confirmation retries replay the receipt;
  a different second confirmation returns 409.
- The application retains the latest accepted usable email Date. An older/equal
  or undated email cannot change status after a dated email has been confirmed;
  it can be linked while keeping the current status. Deleting an import does not
  erase this application-level watermark. Equal dates are handled conservatively.
- Unknown dates, older tracker-relative dates and a regression/final-state change
  require explicit acknowledgement. Email Date is not proof of real event order;
  missing/future/invalid dates and heuristic extraction need human review. Manual
  tracker edits remain available if the user knows facts outside the email.

Dismissal changes only the import's review state. Deleting an import removes its
saved preview and receipt, without undoing a confirmed application update.
Deleting the tracked application detaches its receipts rather than deleting
their private review evidence. Deleting the account cascades its private records.

## Data handling and limits

The API accepts at most **256 KiB** per message and checks the actual stream as
well as a declared length. MIME depth, part/header counts and preview lengths
are bounded. Files need From/Subject headers and a readable message body.

The parser prefers plain text. For HTML-only mail it extracts text without
rendering HTML; scripts, explicit hidden content, blockquotes, attachments and
attached messages are skipped. It does not fetch links/images, open attachments
or execute email content. React displays the preview as escaped text.

The database retains bounded metadata, a **6,000-character preview**, extraction
warnings, matching identifiers and the review receipt until the user deletes
them. Raw `.eml` files and attachments are not persisted. There is no automatic
retention purge yet. Private reads/writes use `Cache-Control: no-store`; raw
message text is excluded from logs and validation error responses.

Status detection covers narrow English confirmation, assessment, interview,
offer, rejection and withdrawal phrases. Ambiguous or unrecognized messages need
a user-selected status. This is not universal ATS/language support or verified
email delivery/authentication. No notifications, follow-up emails, reminders,
phone-call inference, forwarding inbox or Gmail/Outlook integration are added.

## API and implementation

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/email-imports` | Raw `.eml` bytes, `Content-Type: message/rfc822`; 201 for new receipt, 200 for duplicate |
| GET | `/v1/email-imports` | Private bounded list, optional `state`, `limit` and `offset` |
| GET | `/v1/email-imports/{id}` | Review preview, matching reasons and versions; optional `search` |
| POST | `/v1/email-imports/{id}/confirm` | Explicit `version`, `application_id`, `application_version`, `status`, `acknowledge_conflict` |
| POST | `/v1/email-imports/{id}/dismiss` | Dismiss a pending suggestion using its current `version` |
| DELETE | `/v1/email-imports/{id}?version=N` | Delete saved preview/review evidence, without undoing tracker state |

The `.eml` request is a raw binary body, not multipart or a JSON string. The API
map is also available in [API reference](api.md) and the running `/docs`.

Read [parser](../workwise/email_tracking/parsing.py),
[matching](../workwise/email_tracking/matching.py),
[routes/transactions](../workwise/api/routes/email_imports.py),
[migration](../migrations/versions/0017_email_imports.py) and
[review UI](../web/src/EmailImports.tsx). Runtime grants and backup inventories
include the import table. The [roadmap](system-design-roadmap.md) keeps future
mailbox access and automation separate from this selected-file MVP.

Parser references: [Python email parser](https://docs.python.org/3.13/library/email.parser.html),
[MIME message API](https://docs.python.org/3.13/library/email.message.html) and
[Starlette request streaming](https://www.starlette.io/requests/).
