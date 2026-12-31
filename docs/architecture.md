# WorkWise architecture

Company owners publish jobs and review applications; applicants search, apply
and read their status. FastAPI owns the public HTTP boundary. PostgreSQL is the
authority for business data. Notifications are eventually consistent effects in
a separate database, delivered through an outbox and RabbitMQ.

## Processes and data ownership

Selected `.eml` imports and review receipts live in the business database alongside
private external applications. The HTTP service parses a bounded file and creates
a pending receipt; only explicit confirmation updates a tracker record and its
receipt in one version-checked transaction. These updates do not publish internal
hiring events. See [the email-review flow](email-tracking.md#processing-and-matching).

```mermaid
flowchart LR
    Client[React UI / Swagger] --> API[FastAPI: validation, identity, permissions]
    API --> Business[(Business PostgreSQL: users, companies, jobs, applications, outbox)]
    Publisher[Publisher] -->|Poll and lock pending events| Business
    Publisher -->|Persistent message + confirmation| Broker[RabbitMQ]
    Broker --> Worker[Notification worker]
    Worker -->|Receipt + inbox item in one commit| InboxDB[(Notification PostgreSQL)]
    API -->|Subject-scoped internal HTTP| InboxAPI[Internal inbox API]
    InboxAPI --> InboxDB
    Worker -->|Confirmed quarantine copy| DLQ[Dead-letter queue in RabbitMQ]
```

API, publisher, worker and internal inbox API are independent processes. The
outbox is a table in the business database, not a third database. The notification
database holds both inbox items and event receipts. Reference IDs in that
database are not cross-database foreign keys.

For a whiteboard walkthrough of this core hiring/notification path, use the
[board diagram](assets/workwise-architecture-board.svg), its
[editable Excalidraw source](assets/workwise-architecture-board.excalidraw), or the
[full local-stack diagram](assets/workwise-architecture.svg). The external
capture path is described separately below.

The React/TypeScript UI is built by Vite and served as static assets at `/app/`
by the same FastAPI process. It calls `/v1` on the same origin; the development
server proxies those requests. No Node runtime or additional service is required
in the runtime image. Private dashboard reads join display labels in a bounded
database query rather than fetching a job/company/user for every application.
The UI does not authorize operations: every request still passes backend checks.

## Business transaction and delayed delivery

```mermaid
sequenceDiagram
    participant C as Client
    participant A as FastAPI
    participant D as Business PostgreSQL
    participant P as Publisher
    participant Q as RabbitMQ
    participant W as Worker
    participant N as Notification PostgreSQL
    C->>A: Create job or change application
    A->>D: Business write + outbox event
    D-->>A: Commit together
    A-->>C: HTTP success
    P->>D: Lock pending outbox row
    P->>Q: Publish event
    Q-->>P: Publisher confirmation
    P->>D: Commit published_at
    Q->>W: Deliver event
    W->>N: Commit receipt + inbox item
    W->>Q: ACK after commit
```

A broker outage leaves the event pending without undoing the successful business
write. A crash after broker confirmation but before `published_at` commits may
publish the event again. A crash after a worker commits but before ACK may
redeliver it. The receipt's unique event ID and payload check prevent a matching
repeat from adding another inbox item.

This is at-least-once transport with idempotent database effects. Independent
events can be delayed or processed out of order. Retries are bounded; invalid or
exhausted messages go to the DLQ for inspection/replay. Losing the single broker's
disk is outside the demonstrated process-recovery guarantee.

## Business relationships

The [browser extension](extension.md) has a separate private import path:
page metadata → isolated content script → local draft → explicit user Save →
authenticated external tracker API. `external_applications.user_id` owns these
records; company/role labels do not create or reference public employer entities.
They are self-reported and never widen employer/admin access. They use the
business PostgreSQL database, version checks and idempotent creates, but do not
produce job/application notification events. Extension session tokens are not
available to content scripts; the API does not fetch submitted job URLs.

```mermaid
erDiagram
    USERS o|--o{ COMPANIES : owns
    COMPANIES ||--o{ JOBS : lists
    USERS ||--o{ JOB_APPLICATIONS : submits
    JOBS ||--o{ JOB_APPLICATIONS : receives
```

Foreign keys preserve the links. A unique applicant/job pair prevents duplicate
applications. Ownership checks authorize each write. Resource versions reject
stale edits atomically. Optional creation idempotency keys return the original
response for a matching retry. Soft-deleted jobs remain in the database so their
applications/history can be preserved.

`GET /v1/jobs` provides offset pagination, sorting and an exact total.
`GET /v1/jobs/feed` provides ascending-ID cursor traversal without offset/count
queries. Pages reflect current committed data and are not a shared snapshot.

## Operational boundaries

Alembic manages the business schema; notification migrations are separate.
Runtime credentials differ from operator/migration credentials. Request IDs,
metrics and traces connect the HTTP and background work. `/health` checks the
process; `/ready` checks the business database and revision, not every background
dependency. Same-host replicas and one broker do not establish host/broker HA.

The public Vercel demo is reduced to API/database functionality. The full event,
inbox and observability stack runs with Compose. See [verification](verification.md)
for executable evidence and [project structure](project-structure.md) for modules.
