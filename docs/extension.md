# WorkWise extension-first MVP

The extension captures role details before application submission, observes a
matching confirmation, and lets the applicant review/edit a preview before an
explicit Save to WorkWise. Records appear in **My applications → External
tracker**. They belong only to that applicant, including when another user is an
employer or administrator. They are self-reported, not employer-verified records.

## Start WorkWise and load the extension

From the repository root with Docker Desktop running:

```powershell
.\.venv\Scripts\python.exe -m scripts.docker.create_env --add-missing
docker compose --env-file .env.docker up --build --detach --wait
```

This runs migration `0016`, which adds the external table without changing
existing users, jobs or applications, and grants the runtime role access.
Open `http://127.0.0.1:8001/app/` and create an account if needed.

1. In Chrome open `chrome://extensions` (Edge: `edge://extensions`).
2. Enable Developer mode, choose **Load unpacked**, and select the repository's
   `extension/` folder containing `manifest.json`.
3. Pin **WorkWise Application Capture** to the toolbar.
4. Open its popup. The default server is `http://127.0.0.1:8001`. If your API uses
   another port/origin, expand **WorkWise connection** and set it explicitly.
5. Sign in with your WorkWise account. Web and extension logins are separate in
   this MVP. The popup shows the current connected username and server.

No npm install/build is needed for the extension. To make an archive instead:

```powershell
.\.venv\Scripts\python.exe -m scripts.deploy.package_extension
```

Extract `performance-results/workwise-extension.zip`, then load that extracted
folder. The archive includes only eight explicitly allowed runtime files, no
credentials, tests, fixtures or dependency folders. It is not a Web Store release.

## Supported capture modes

| Mode | What to do | Boundary |
|---|---|---|
| Opt-in Greenhouse/Lever adapters | On a supported origin, choose **Enable on this site** before applying | Granted origin only; top frame; extraction/confirmation heuristics depend on page markup |
| Click-based capture | Open a role page and choose **Capture this page** | Prefer a single Schema.org JobPosting, then page heading; missing company/location are editable |
| Manual tracker entry | Add application in the web tracker | Self-reported, no detected browser confirmation |

Automatic origins: `boards.greenhouse.io`, `job-boards.greenhouse.io`,
`boards.eu.greenhouse.io`, `jobs.lever.co`, `jobs.eu.lever.co` (HTTPS).
Access to other HTTPS origins is optional and requested only when connecting a
chosen WorkWise server. Merely declaring optional permissions does not grant
access to every site. Localhost backend access is declared at installation.

The extractor reads JobPosting JSON-LD and bounded role/company/location
selectors. It does not read input values, cover letters, uploaded resumes or
password fields. Unrecognised or ambiguous fields are left for review. It stores
a cleaned job URL, retaining recognised role IDs while discarding tracking
parameters/fragments. Generic URLs whose role identifier uses an unrecognised
query key may need an edited URL/role to distinguish listings.

The detectors have Greenhouse/Lever-style fixtures and heuristic adapters, not a
claim of compatibility with every current ATS version, embedded form or language.

## Confirmation and review

A success phrase must be visible. Failed submissions, newsletter thanks and
hidden success messages do not count. A receipt is associated only with a recent
draft in the same tab and origin, with a matching job URL/path. The extension
captures details before navigating; a generic receipt with no correlatable role
does not silently pick another draft. New domains/iframes require a new capture
or a user-reviewed status update.

On a matched receipt the extension displays a badge and a small **Review in
WorkWise** action. The preview opens the specific draft, even with multiple job
tabs. No server record is created until Save. Without confirmation, status starts
as **Saved**; the user can explicitly choose **Applied** if they submitted it.
The displayed application date is editable and is not taken from `datePosted`.

## Safe local demo

These pages are fictional. They simulate a successful submission and never apply
for a real job. Serve them in a separate terminal:

```powershell
.\.venv\Scripts\python.exe -m http.server 8766 --bind 127.0.0.1 --directory extension/fixtures
```

1. Open `http://127.0.0.1:8766/greenhouse.html`.
2. Use the extension toolbar → **Capture this page**. Confirm the company/role
   draft exists and status is Saved. Leave it unsynced for now.
3. Click **Simulate application submission** on the fixture.
4. Open the extension again or use **Review in WorkWise**. The earlier role
   details survive the generic receipt; status becomes Applied.
5. Review/edit details and click **Save to WorkWise**. Open the external tracker
   using the same server and account; refresh to see the new record.
6. Repeat on `/lever.html`. Try two tabs and a refresh after confirmation.
7. To check offline handling, disconnect only your disposable demo API, click Save,
   restore it, and retry the same draft. Never interrupt someone else's stack.

## Privacy, retries and data ownership

```mermaid
flowchart LR
    P[Job page: metadata + confirmation] --> C[Isolated content script]
    C --> W[Extension service worker: local draft]
    U[User reviews and clicks Save] --> W
    W -->|JWT + stable idempotency key| A[FastAPI: current-user authorization]
    A --> D[(Private external applications in business PostgreSQL)]
    D --> T[Applicant's external tracker]
```

Tokens are held in extension session storage, separate from page scripts, and
are not persisted alongside drafts. Local storage is restricted to trusted
extension contexts. Popup messages can authenticate/save; content-script messages
can only capture metadata or open the preview, with frame/origin checks. The API
request destination is the user-configured WorkWise server, never a URL supplied
by a page. No wildcard CORS change is required for background host-permitted
requests. Access/refresh tokens remain subject to backend logout/revocation.
Closing the browser or reloading the extension requires signing in again.
**Disconnect** clears the extension's local session without logging out other
WorkWise sessions; use the web app's account-wide logout to revoke them.

Reviewed requests are written locally before network I/O. A failed/uncertain save
stays pending; the user manually retries. A worker restart retains the draft and
request key. No record is marked synced before server success. Pending requests
are bound to both user ID and server origin and cannot sync under another
account. Editing a payload makes a new operation/key. API idempotency replays the
original snapshot for 24 hours; a unique per-user normalised company/role/job-URL
identity rejects later duplicates. The MVP represents one tracked application
per such identity; intentional reapplications need a distinct listing or removal
of the prior record. Separate roles/URLs/accounts remain distinct.

Drafts expire after seven days. Up to 50 recent drafts are retained; older saved
or unreviewed captures may be evicted, while unexpired pending requests are not
evicted to make room. Review/sync pending drafts before expiry. Unsaved edits in
the open form are not durable until Save is attempted. Discarding a local draft
does not delete a server record. Deleting a tracker record requires confirmation
and its current version; it does not withdraw an application from an employer.

External statuses are manually maintained after capture: Saved, Applied,
Assessment, Interview, Offer, Not selected, Withdrawn. There is no mailbox sync,
automatic follow-up sending or inferred phone-call status in this MVP. Private
external writes do not create public companies/jobs or notification events.

The web tracker now also supports selected [.eml import and reviewed updates](email-tracking.md).
This is separate from the extension and does not require mailbox access.
Forwarding/mailbox connections remain [planned work](system-design-roadmap.md#next-milestone-email-based-application-tracking).

## Verification and implementation references

From `web/`, `npm test` checks extraction, negative confirmations, tab correlation,
trusted-message boundaries, durable same-key retries/account isolation, and the
tracker forms/read/update/delete paths. `npm run build` checks TypeScript and the
production UI. The Python suite uses PostgreSQL and includes privacy, invalid
URLs/input limits, idempotency, concurrent deduplication and a preservation-focused
migration test. `ruff` checks application/migration/test/operator code.

Extension worker tests simulate Chrome APIs; fixtures do not prove compatibility
with all live third-party sites. Actual browser permission prompts, unpacked
installation and a real ATS page should be checked manually with the steps above.
No third-party application should be submitted merely to test the extension.

Official API references: [content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts),
[activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab),
[host-permitted requests](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests),
[storage](https://developer.chrome.com/docs/extensions/reference/api/storage),
[dynamic injection](https://developer.chrome.com/docs/extensions/reference/api/scripting),
and [JobPosting data](https://schema.org/JobPosting).
