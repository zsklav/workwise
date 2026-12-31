# WorkWise

WorkWise helps applicants find jobs and keep track of applications, while company
owners publish roles and review candidates. A browser extension captures roles
from other job sites into a private external tracker, so applications made
outside WorkWise can be tracked alongside the hiring workflow.

Built with React, TypeScript, FastAPI and PostgreSQL, with an outbox/RabbitMQ
pipeline for background notifications.

[Live API docs](https://workwise-murex.vercel.app/docs) ·
[GitHub](https://github.com/zsklav/workwise) ·
[Documentation](docs/README.md) ·
[Code walkthrough](docs/project-structure.md)

The public demo is an API-only deployment. Run Docker Compose locally for the
web UI, browser-extension workflow, notification services and observability.
See [deployment scope](docs/deploy-vercel-supabase.md) for the reduced demo's limits.

## What you can do

| Workflow | Included |
|---|---|
| Find and apply | Search/filter jobs, create an account and submit an application. |
| Manage hiring | Create companies/jobs, review candidates and update application status. |
| Track external roles | Capture a job in the extension, review before saving, or add it manually; maintain private status, dates and notes. |
| Review email updates | Import a selected `.eml`, match an existing external role, then confirm a status update with version checks. |
| Read updates | View the authenticated notification inbox after hiring changes. |
| Handle conflicting writes | Version checks reject stale edits; idempotency keys make supported create retries safe. |

External records are self-reported and visible only to their owner, including
when another user is an admin. Automatic capture/confirmation adapters are
opt-in for supported Greenhouse/Lever origins; other pages use explicit capture.
See [extension permissions, setup and limits](docs/extension.md).

## Quick start

Install Python and Docker Desktop with Linux containers. Open a terminal in the
cloned repository root, the directory containing `compose.yaml`, then run:

```powershell
python -m scripts.docker.create_env --add-missing
docker compose --env-file .env.docker up --build --detach --wait
```

The helper creates `.env.docker` or appends missing keys while preserving existing
credentials. Compose builds the UI, applies migrations/grants and starts services.

| Open | Address |
|---|---|
| Web app | <http://127.0.0.1:8001/app/> |
| API / Swagger | <http://127.0.0.1:8001/docs> |
| Readiness | <http://127.0.0.1:8001/ready> |
| Jaeger traces | <http://127.0.0.1:16686> |

Create an account in the UI. To try the complete hiring flow, use one account to
create a company/job and another to apply, then review as the company owner.
For browser capture, follow the [extension's fictional demo](docs/extension.md#safe-local-demo).
For selected-email updates, follow the [.eml import and review demo](docs/email-tracking.md#try-it-locally).

Stop with `docker compose --env-file .env.docker down` to retain stored data.
[Local setup](docs/local-setup.md) covers native Python/PostgreSQL, administrator
creation and troubleshooting. For existing stacks, use the
[code/schema upgrade procedure](docs/docker-ci.md#commands).

## Architecture

```mermaid
flowchart LR
    UI[React UI / Swagger] --> API[FastAPI]
    Extension[Browser extension: review and Save] --> API
    API --> DB[(Business PostgreSQL)]
    Publisher[Outbox publisher] -->|Poll committed events| DB
    Publisher --> RabbitMQ[RabbitMQ]
    RabbitMQ --> Worker[Notification worker]
    Worker --> InboxDB[(Notification PostgreSQL)]
    API --> InboxAPI[Internal inbox API]
    InboxAPI --> InboxDB
```

- **Business writes:** JWT authentication, roles/ownership, validation and optimistic
  concurrency checks run on the server. The outbox lives in the business database.
- **Background delivery:** Business changes and events commit together; the publisher
  sends later. Worker receipts make repeated deliveries have idempotent effects.
  Retries, DLQ and replay handle bounded failure paths.
- **External capture:** Metadata stays in a local draft until the user saves it.
  The private tracker is separate from public jobs and internal applications.

Read [architecture and transaction boundaries](docs/architecture.md),
[delivery guarantees](docs/distributed-systems.md) and the
[engineering case study](docs/engineering-case-study.md).

## Repository map

```text
workwise/      FastAPI routes, data models, auth, messaging and inbox service
web/           React/TypeScript UI and frontend/extension tests
extension/     Buildless Manifest V3 extension and fictional capture fixtures
migrations/    Business-database Alembic revision history
scripts/       Database, Docker, deployment, smoke and performance tools
tests/         Backend API, database, messaging and operational tests
docker/        PostgreSQL initialization, monitoring and optional gateway
docs/          Setup, architecture, API reference, evidence and study guides
.github/       CI workflow
```

Start with [project structure and reading order](docs/project-structure.md) to
trace a request, an external capture or a notification through the code. Root
configuration stays next to `compose.yaml`; `main.py` is a compatibility entry point.

## Stack and decisions

| Area | Choice and purpose |
|---|---|
| UI | React, TypeScript and Vite for interactive forms and dashboards; static build served by FastAPI. |
| Extension | Manifest V3, plain JavaScript and Chrome APIs; no separate build step. |
| API | Python 3.13, FastAPI and Pydantic for typed HTTP contracts and input validation. |
| Data | PostgreSQL, SQLAlchemy 2, Psycopg 3 and Alembic for relational data, transactions and migrations. |
| Delivery | RabbitMQ/Pika, a transactional outbox and separate notification storage. |
| Operations | Docker Compose, GitHub Actions, OpenTelemetry/Jaeger and Prometheus/Grafana. |
| Verification | Pytest, Vitest/Testing Library, HTTPX and k6. |

Python direct dependencies are pinned, but are not a complete transitive lock.
The UI uses `web/package-lock.json`. See [frontend decisions](docs/frontend.md),
[auth](docs/auth.md) and [Docker/CI](docs/docker-ci.md) for details.

## Verification and measured results

The latest local checkpoint passed **550 backend tests and 33 frontend/extension
tests**, plus the production UI build and lint checks. Backend tests use a
dedicated PostgreSQL test database. Extension tests simulate Chrome APIs;
installed-extension checks and live ATS compatibility are separate manual checks.
See [the email MVP checkpoint and boundaries](docs/evidence/2026-12-31-email-tracking.md).

With Python dependencies and the dedicated test database configured:

```powershell
python -m pytest -q --tb=short
python -m ruff check workwise scripts tests migrations
```

For the UI/extension suite and production build:

```powershell
cd web
npm ci
npm test
npm run build
```

CI covers PostgreSQL behavior, frontend builds and Docker failure/security checks.
The [verification guide](docs/verification.md) explains separate SQL, load and
recovery runs; interruption demos require a disposable stack.

A local **50K-row SQL experiment** reduced median company-filtered first-page
execution time from **0.570 to 0.111 ms** with a composite index. This is a warmed
SQL measurement, not end-to-end API latency. Separate k6 evidence recorded
3,600 measured requests without failures; concurrent cursor cases also showed
higher tail latency. See [performance methods and limits](docs/performance.md).

## Current limits and next steps

- The public deployment is reduced; the full local stack is not a production HA deployment.
- Web sessions live in memory, so a page reload requires login; the extension has
  a separate login. Resume upload, password reset and admin tools remain API workflows.
- External captures depend on page markup and user review. Selected `.eml`
  imports suggest status updates for review; they do not verify employer decisions
  or automatically read a mailbox or track calls.
- Resume files use local storage with format/size checks; malware scanning and
  shared object storage are pending. The SMTP sender has not been verified with
  a real server, and addresses are not verified.
- Deep offsets still scan earlier rows. The public job feed offers ID cursors;
  other listings/sorts have different pagination costs. MFA and caching are pending.

**Email tracking MVP:** selected `.eml` import, matching to existing private
records, explicit confirmation and review receipts are implemented locally.
**Planned next:** follow-up reminders/drafts and opt-in forwarding/mailbox
connections, with consent, retention and reconciliation rules.
Read the [roadmap and acceptance checks](docs/system-design-roadmap.md#next-milestone-email-based-application-tracking).

For topic-by-topic guides, operational commands and historical evidence, use the
[documentation index](docs/README.md).
