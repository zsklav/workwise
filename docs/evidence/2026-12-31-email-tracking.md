# Selected-email MVP verification, 31 December 2026

Local development verification on Windows, Python 3.13.5 and PostgreSQL 17.6.
This is not a public deployment or a mailbox-provider integration.

| Check | Result |
|---|---|
| Full backend suite on an isolated PostgreSQL cluster | 550 passed, zero failures/errors/skips |
| Frontend/extension suite | 33 tests across five files passed |
| TypeScript and Vite production build | Passed |
| Ruff | Passed |
| Separate real HTTP integration | Eight checks passed against a disposable Uvicorn/PostgreSQL instance |
| Docker packaging and local upgrade | Image built; schema `0016` → `0017`; API readiness and `/app/` returned 200 |
| Private email boundary | Anonymous email listing returned 401; owner/admin isolation covered by PostgreSQL tests |

## What was exercised

New parser cases cover bounded messages, MIME complexity, visible plain-text
extraction, hidden/quoted/attachment content, conflicting status phrases,
unrecognized dates and line-ending-stable repeat uploads. Matching cases cover
same-company different roles, the same title at different listing URLs, literal
manual search, confirmed threads and conflicting extracted labels.

API/database cases prove that upload does not update the application; confirmation
uses both current versions; identical confirmation retries do not reapply;
concurrent uploads/reviews have one committed effect; injected post-flush failure
rolls back the application and receipt; and late/undated messages cannot roll back
a dated confirmed state. The chronology watermark survives receipt deletion.
Migration tests preserve legacy external rows, notes, versions and timestamps.

Component tests cover actual selected-file request bodies, Content-Type retention
through token refresh, target/status review, ambiguous/manual choices, stale
preview recovery, older-message options, oversized file rejection, escaped email
markup and deleting review evidence without an application update.

The separate real HTTP check used the two fictional repository `.eml` fixtures:
pending import, existing-role match, explicit Applied confirmation, same-request
retry, later Interview confirmation, duplicate file, older-message rejection and
a second account with no access. It created only temporary fictional accounts.
The review servers and temporary PostgreSQL clusters were stopped and removed.

## Existing local Docker data

The upgrade retained counts of **2 users, 1 company, 1 job, 1 hiring application
and 1 external application**. The new import table started empty. No fixture
email was imported into those existing user accounts. Runtime grants and backup
inventories include the new table; the old business rows were not reseeded.

## Verification boundaries

Browser automation could not establish a usable local preview tab in this
session, so no installed-browser visual/end-to-end check is claimed. The review
flow was checked through component tests and real HTTP instead. A maintainer can
follow the [fictional email demo](../email-tracking.md#try-it-locally) in the
upgraded Docker app.

No real mailbox, forwarded message receiver, third-party job submission or
outbound email was used. Extraction is heuristic English text matching; sender,
thread identifiers and Date are unverified. Raw messages/attachments are not
retained, while bounded previews and receipts stay until explicit deletion.
Changed MIME/headers may produce a new receipt. Equal/missing event times are
handled conservatively; this is not universal semantic deduplication or proof of
real-world employer status/order.

The local JUnit and sanitized HTTP summary are under ignored
`performance-results/email-review/`. See [testing](../testing.md),
[email tracking](../email-tracking.md) and [verification](../verification.md)
for the prerequisites and commands to reproduce behavior.
