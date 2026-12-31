# WorkWise frontend

A React/TypeScript UI for the existing API, using Vite, plain CSS and Lucide
icons. It reads real API data; it does not substitute hardcoded jobs when a
request fails. Existing seed data is explicitly fictional.

The UI preserves the forest-green palette and DM Sans/Manrope typography while
using task-focused dashboard headings, readable notification titles, page-scoped
counts, removable filter chips and single-column cards on small phones. Unknown
notification messages are displayed unchanged; formatting a known message adds
no per-item API lookups. Current validation includes 33 frontend/extension tests.

**My applications → External tracker** is a separate applicant-private view for
off-platform roles. It supports manual entries, browser captures, status/notes
updates, filtering and version-checked edits/removal. Captures are user-reviewed
records, not employer verification. See [extension setup](extension.md).

**Updates from your inbox** imports selected `.eml` files into a private review
queue. It previews plain text, explains candidate matches and requires target,
status and an acknowledgement before confirming. Older email updates and stale
previews have explicit recovery paths. See [email tracking](email-tracking.md).

## Run it

With the backend and PostgreSQL configured, install Node 24 LTS and run:

```powershell
cd web
npm ci
npm run dev
```

Open `http://127.0.0.1:5173/app/`. The development server proxies `/v1` to
`http://127.0.0.1:8000`. To use a different local backend, set `WORKWISE_DEV_API`
before starting Vite. No frontend environment file contains credentials.

For one process, run `npm run build` inside `web/`, then start/restart FastAPI
from the repository root. It mounts `web/dist` at `/app/` if an index exists.
An API-only install works without that directory. Missing API paths retain
JSON 404 responses. Static assets load without querying the database.

Docker's Node build stage compiles the UI; only static files enter the Python
runtime image. The normal Compose command serves `/app/` on its API port
(`http://127.0.0.1:8001/app/` by default). Node is not required in the runtime.
This repository change has not deployed a frontend to the public Vercel demo.

## User flows

- Public job search: keywords, remote, job type, company and minimum listed pay.
  Next/previous navigation uses the ID cursor feed; changing filters resets it.
- Signup/login and an optional cover note when applying. Retries of unchanged
  input reuse an idempotency key; changing the input generates a new key.
- My applications: own applications, status filtering and closed-listing history.
- Employer dashboard: own companies, company creation, job posting, private
  candidate notes, shortlisting, rejection and hiring. Reviews send the displayed
  version. A 409 triggers a fresh read and asks the user to review before retrying.
- Inbox: read updates and mark them read. A reduced deployment shows a retryable
  unavailable state and directs users to their application status.

## Decisions and limits

React is suitable for these interactive forms and stateful dashboards. TypeScript
checks API shapes during the build; it does not validate arbitrary server JSON at
runtime. Vite provides a small development/build setup. Plain CSS keeps this UI
independent of a component framework. Hash navigation needs no SPA catch-all that
could hide an API error. Server rendering is unnecessary for this portfolio demo;
public search-engine indexing would justify revisiting that choice.

The UI and API share an origin, so production does not need an additional CORS
allowlist. Access and refresh tokens live only in module memory, with one shared
refresh operation for concurrent 401 responses and one retry per call. A reload
requires a new login. This keeps tokens out of persistent browser storage, but
does not protect a running page from XSS. Backend authorization remains decisive;
hiding a button is not a permission check. Logout revokes all account sessions.

New private reads are `GET /v1/companies/mine`,
`GET /v1/applications/mine/summary` and
`GET /v1/jobs/{job_id}/applications/summary`. They preserve applicant/owner/admin
boundaries, return `Cache-Control: no-store`, and bound results to 100 rows.
Application summaries load job/company labels with the application query rather
than adding per-card HTTP requests. Other existing endpoint contracts are intact.

The company search filter lists the first 100 companies. Dashboards use offset
pagination; the public job feed uses cursors. Salary values are shown as stored:
the backend has no currency/pay-period fields, so the UI does not invent them.
There are no WebSockets or background polls; refresh reads current status.
Resume upload, password reset, job editing/deletion and admin operations remain
available through the API/Swagger. Fonts use a system fallback if Google Fonts
is unavailable. Do not claim these missing screens, SSR or live deployment.

## Five-minute demo

1. Start the Docker stack and open `/app/`. Use two disposable test accounts.
   Seed fictional companies/jobs via `scripts.deploy.seed_demo` if needed.
2. Browse roles; search a term, toggle remote and clear filters.
3. Sign in as an applicant, open a role and send a short note. Check My applications.
4. Sign out, sign in as that company's owner, open For employers and review the
   application. Shortlist it, then mark it hired if that fits the demonstration.
5. Sign back in as the applicant. Read the new status and the inbox update, and
   mark it read. The inbox step requires the full notification stack.

Do not use a real person's resume or personal data for demonstrations.

## Validation

```powershell
cd web
npm test
npm run build
npm audit --audit-level=high
```

Vitest mocks HTTP to exercise failure paths; backend PostgreSQL tests verify
permissions, pagination, history and the joined summary query. CI has a frontend
job and builds the UI into the container image. Official references:
[Vite deployment](https://vite.dev/guide/static-deploy.html) and
[FastAPI static files](https://fastapi.tiangolo.com/tutorial/static-files/).

An accurate resume bullet once you can explain the code:

> Built a responsive React/TypeScript frontend for job search, applications and
> employer reviews, integrating JWT sessions, idempotent submissions and
> version-conflict recovery with FastAPI APIs.
