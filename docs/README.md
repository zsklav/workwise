# WorkWise documentation

[Project overview](../README.md) · [Code map](project-structure.md) ·
[Run locally](local-setup.md)

## Start here

| Your goal | Read |
|---|---|
| Understand the product and try it | [Root README](../README.md), then [local setup](local-setup.md) |
| Read the implementation | [Project structure and reading order](project-structure.md), then [architecture](architecture.md) |
| Use the HTTP API | [API reference and examples](api.md); the running server's `/docs` has exact schemas |
| Try browser capture | [Extension installation and fictional demo](extension.md) |
| Import a selected email update | [.eml import, matching and confirmation](email-tracking.md) |
| Prepare a walkthrough/interview | [Study guide](study-guide.md) and [engineering case study](engineering-case-study.md) |
| Check evidence or reproduce results | [Testing](testing.md), [verification](verification.md) and the checkpoints below |

## Product and data

- [Frontend: development, decisions and five-minute demo](frontend.md)
- [Extension: capture, permissions, retry behavior and external tracking](extension.md)
- [Email tracking: selected .eml import, matching and explicit status review](email-tracking.md)
- [API reference, authentication walkthrough and example bodies](api.md)
- [Authentication, roles and ownership](auth.md)
- [Company contracts and constraints](companies.md)
- [Concurrent updates and stale-write protection](concurrency.md)
- [Creation idempotency and the application workflow](idempotency-applications.md)
- [Password reset and resume upload](password-reset-and-resume.md)
- [Database CRUD evolution and persistence notes](database.md)
- [Migration history and baseline adoption](migrations.md)

## Architecture and operations

- [Architecture, storage ownership and transaction boundaries](architecture.md)
- [Module responsibilities and executable entry points](project-structure.md)
- [Distributed delivery, failures, DLQ and replay](distributed-systems.md)
- [Authenticated inbox and tracing workflow](notifications-tracing.md)
- [Docker setup, upgrades and CI](docker-ci.md)
- [Session, rate-limit and broker permission hardening](security-hardening.md)
- [Logs, request IDs and HTTP metrics](observability.md)
- [Prometheus/Grafana, alerts and retention](monitoring-retention.md)
- [Backups and isolated restore drills](backup-restore.md)
- [Multiple API/worker instances and gateway behavior](multiple-instances.md)
- [Vercel/Supabase reduced public deployment](deploy-vercel-supabase.md)
- [Alternative Render deployment notes](deploy-render.md)
- [Diagram files and editable sources](assets/README.md)

## Verification and evidence

- [Tests: prerequisites, isolation and coverage boundaries](testing.md)
- [Reproduce SQL, k6 and failure-recovery checks](verification.md)
- [Performance methods, results and tradeoffs](performance.md)
- [Peer-testing protocol](peer-testing.md)

| Checkpoint | What it records |
|---|---|
| [31 December: selected-email tracking](evidence/2026-12-31-email-tracking.md) | 550 backend tests, 33 frontend/extension tests, real HTTP review checks, migration preservation and browser verification boundaries |
| [30 December: extension and external tracker](evidence/2026-12-30-extension.md) | 518 backend tests, 25 frontend/extension tests, build/lint checks, simulated Chrome APIs and a separate installed-extension smoke check |
| [22 December: frontend](evidence/2026-12-22-frontend.md) | Earlier UI/API checkpoint and browser hiring/inbox checks |
| [21 December: load and recovery](evidence/2026-12-21-verification.md) | k6, SQL and Docker recovery results, with [aggregate JSON](evidence/2026-12-21-verification.json) |

Checkpoint counts describe those runs; older counts are historical, not the
current suite size. Synthetic fixtures and local timings do not establish user
adoption or production capacity. Read each report's scope before quoting it.

## Planned work

[The system design roadmap](system-design-roadmap.md) separates the implemented
selected-email MVP from future mailbox access, reminders, measured search,
storage and operational improvements. The case study also contains an additional
application-audit proposal.
