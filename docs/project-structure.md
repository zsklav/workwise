# Project structure

Application code lives in the `workwise` package. Configuration, migrations,
Docker files, operator scripts, tests and documentation have separate locations.
Run the commands below from the repository root with the virtual environment active.

[Documentation index](README.md) · [Local setup](local-setup.md) · [Architecture](architecture.md)

## Read the code in this order

| Step | Follow this path | What to understand |
|---|---|---|
| 1. One API request | [API assembly](../workwise/api/main.py) → [job routes](../workwise/api/routes/jobs.py) → [schemas](../workwise/api/schemas.py) → [session](../workwise/db/session.py) and [models](../workwise/db/models.py) | Validation, request-scoped sessions, relationships and commit boundaries. |
| 2. Permissions and conflicting edits | [Security dependencies](../workwise/core/security.py) → [company routes](../workwise/api/routes/companies.py) → [concurrency helpers](../workwise/api/concurrency.py) | Which user may write and how a stale revision becomes 409. |
| 3. Browser workflow | [Web bootstrap](../web/src/main.tsx) → [App](../web/src/App.tsx) → [API client](../web/src/api.ts) → [job screens](../web/src/Jobs.tsx) and [dashboards](../web/src/Dashboards.tsx) | Navigation, forms, refresh/retry behavior and the server's authority. |
| 4. External capture | [Popup](../extension/popup.js) → [background worker](../extension/background.js) → [extractor](../extension/capture.js) / [content observer](../extension/content.js) → [external routes](../workwise/api/routes/external.py) → [tracker UI](../web/src/ExternalTracker.tsx) | Metadata capture, confirmation correlation, reviewed Save and private storage. |
| 5. Delayed notifications | [Job/application routes](../workwise/api/routes/applications.py) → [event contracts](../workwise/messaging/events.py) → [publisher](../workwise/messaging/publisher.py) → [worker](../workwise/messaging/worker.py) → [inbox storage](../workwise/notifications/store.py) | Atomic outbox writes, publish/ACK boundaries and deduplicated effects. |
| 5a. Email review | [Review UI](../web/src/EmailImports.tsx) → [import routes](../workwise/api/routes/email_imports.py) → [parser](../workwise/email_tracking/parsing.py) and [matching](../workwise/email_tracking/matching.py) → [receipt model](../workwise/db/models.py) | Pending imports, owner-scoped matching, explicit confirmation and versioned atomic updates. |
| 6. Verify the behavior | [Backend fixtures](../tests/conftest.py), [concurrency tests](../tests/api/test_concurrency.py), [external tests](../tests/api/test_external.py), [extension tests](../web/src/extension.test.js) and [CI](../.github/workflows/ci.yml) | Test isolation, privacy, retries, failures and verification limits. |

For a concept-first explanation before reading implementation details, use the
[study guide](study-guide.md). For screen-by-screen frontend files, use the
[web directory guide](../web/README.md).

## Where code belongs

| Directory | Responsibility |
|---|---|
| `web/` | React/TypeScript UI, locked npm dependencies, frontend tests and Vite build. |
| `extension/` | Buildless Manifest V3 capture extension, popup, worker, parser and fictional demo pages. |
| `workwise/api/frontend.py` | Optional `/app/` static mount; missing builds leave an API-only install. |
| `workwise/api/main.py` | Assemble the public FastAPI app, middleware, error handler and routers. |
| `workwise/api/routes/` | Auth, companies, jobs, internal/external applications, resumes, notification gateway and operational endpoints. |
| `workwise/api/idempotency.py` | Actor/operation/key reservation and original response replay in the business transaction. |
| `workwise/api/dependencies.py` | Shared request-scoped database session dependency. |
| `workwise/api/concurrency.py` | Revision validation and atomic ORM conflict translation. |
| `workwise/api/schemas.py` | Shared public request/response models; external/email routes keep their feature-specific schemas locally. |
| `workwise/core/` | Settings, repository paths, authentication helpers, logs/metrics and tracing. |
| `workwise/core/auth_sessions.py`, `auth_limits.py` | Refresh rotation/account revocation and PostgreSQL-backed authentication limits. |
| `workwise/db/` | Jobs database engine/session setup and ORM models. |
| `workwise/messaging/` | Event contracts, broker operations, outbox publisher, consumer, heartbeat and replay. |
| `workwise/email_tracking/` | Bounded selected-email parsing and explainable candidate matching; no mailbox connection or email sending. |
| `workwise/notifications/` | Independent inbox API, service-token contracts, notification storage and schema upgrade. |
| `workwise/cli/` | Local admin creation, read-only database check and historical baseline helper. |
| `workwise/operations/` | Service scrape authentication/aggregates and bounded retention CLI. |
| `scripts/database/` | Privileged jobs/notification migration runners, runtime grants, snapshot backups and isolated restore drills. |
| `scripts/docker/` | Generate or extend ignored Docker configuration without exposing secrets. |
| `scripts/deploy/` | Deployment checks, fictional demo seeding and allowlisted extension packaging. |
| `scripts/smoke/` | Executable API, failure-recovery and inbox/tracing demos for disposable stacks. |
| `scripts/performance/` | Isolated fixture lifecycle, pooled HTTP workloads, report generation and temporary-table query-plan comparisons. |
| `tests/` | `api`, `db`, `messaging`, `notifications`, `observability`, `cli` test groups; shared root fixtures. |
| `migrations/` | Existing jobs Alembic revision history and environment. |
| `docker/` | Database initialization scripts mounted by Compose. |
| `docker/monitoring/` | Prometheus scrape/alert configuration, rule tests and provisioned Grafana dashboard. |
| `docker/gateway/` | HAProxy readiness routing for the optional multiple-instance profile. |
| `docs/` | Design explanations, setup, guarantees and operational instructions. |

Backend tests are grouped by responsibility under `tests/`. UI and extension
tests live in `web/src/` and run together through Vitest; the extension's runtime
folder contains only its buildless source and fictional fixture pages.

Jobs and inbox storage remain separate. The inbox's storage module now belongs
to `workwise/notifications/store.py`; the worker imports it explicitly. Shared
infrastructure helpers do not import API routers or create application instances.
Use absolute `workwise.*` imports to make these boundaries visible.

## Entry points

| Purpose | Command |
|---|---|
| Public API | `python -m uvicorn workwise.api.main:app --reload --no-access-log --no-proxy-headers` |
| Internal inbox API | `python -m uvicorn workwise.notifications.api:app --host 0.0.0.0 --no-access-log` |
| Publisher | `python -m workwise.messaging.publisher` |
| Worker | `python -m workwise.messaging.worker` |
| DLQ replay | `docker compose --env-file .env.docker run --rm --no-deps replay --event-id <UUID>` |
| Create admin | `python -m workwise.cli.manage_users create-admin <username>` |
| Read-only jobs check | `python -m workwise.cli.check_db` |
| Jobs migrations/grants | `python -m scripts.database.migrate` |
| Inbox migrations/grants | `python -m scripts.database.migrate_notifications` |
| Docker config | `python -m scripts.docker.create_env --add-missing` |
| Docker database backup | `python -m scripts.database.backup backup` |
| Restore verification copies | `python -m scripts.database.backup drill backups/<checkpoint>` |
| Multiple-instance demo | `python -m scripts.smoke.scale --allow-service-interruption` |
| Full test suite | `python -m pytest -q --tb=short` |
| UI/extension tests | `npm --prefix web test` (after `npm --prefix web ci`) |
| UI production build | `npm --prefix web run build` |
| Extension archive | `python -m scripts.deploy.package_extension` |
| Fictional capture pages | `python -m http.server 8766 --bind 127.0.0.1 --directory extension/fixtures` |
| Native k6 fixture load | `python -m scripts.performance.run --engine k6` |
| Temporary-table SQL benchmark | `python -m scripts.performance.query_plan` |

The internal service and background commands require their configured databases
and broker; Compose supplies those environments. For the complete Docker demo,
use `docker compose --env-file .env.docker up --build --detach --wait`.

The root `main.py` remains a small compatibility entry point, so the earlier
`python -m uvicorn main:app --reload` command still loads the same application.
New documentation and Docker use the explicit package path.

Smoke demos are now `python -m scripts.smoke.api`,
`python -m scripts.smoke.concurrency`,
`python -m scripts.smoke.distributed --allow-service-interruption` and
`python -m scripts.smoke.notifications --allow-service-interruption`.
They retain their existing disposable-stack behavior; see the Docker and
distributed-systems guides before running interruption demos.

## Configuration and migrations

`.env`, `.env.docker`, their examples, `alembic.ini`, `pytest.ini`, Dockerfile and
Compose configuration remain at the root. `workwise/core/paths.py` locates that
root consistently on Windows and inside the Docker image. Scripts run as modules,
without editing `sys.path`. `pytest.ini` points discovery to grouped tests.

Alembic history stays in `migrations/versions/`; do not rename existing revision
IDs or move applied revisions to make numbering prettier. Notification storage
has a separate migration runner in `workwise/notifications/`.

## Keep generated and local files separate

- Commit source, migrations, configuration examples, focused guides and selected
  sanitized evidence. The [documentation index](README.md) groups guides by task.
- Keep credentials in ignored `.env` / `.env.docker`, never in source or examples.
- `.venv/`, `node_modules/`, `web/dist/`, Python/tool caches and coverage output
  are local dependencies/build artifacts.
- `performance-results/`, `backups/`, `backup-reports/` and `data/` hold generated
  reports, archives or private uploads. They are ignored; do not treat them as code.
- Keep root deployment/tool configuration at the root where Docker, Alembic,
  Pytest and hosting tools expect it. `main.py` keeps the older Uvicorn entry point working.
