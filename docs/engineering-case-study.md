# WorkWise: engineering a reliable hiring workflow

WorkWise connects an applicant searching for work with a company owner reviewing
applications. Its engineering problem is preserving correct business state when
requests race, clients retry, or background services fail. The React UI makes
those states demonstrable; PostgreSQL remains the business source of truth.

This document separates implemented guarantees from proposed work. Shortlisting
is an external outcome; the project can provide inspectable evidence of skills,
not a guarantee of an interview.

## Three decisions to demonstrate

| Problem | Implemented decision | Inspectable proof | Boundary |
|---|---|---|---|
| A job/application write succeeds while RabbitMQ is unavailable | Commit the business change and outbox event in one PostgreSQL transaction; publish later with confirmation | [Recovery checks](distributed-systems.md) and [measured checkpoint](evidence/2026-12-21-verification.md) | Notification delivery is delayed; one broker is not broker HA |
| A publisher/worker crashes at a commit/acknowledgement boundary | At-least-once transport with unique event receipts and idempotent database effects | Duplicate/restart recovery assertions and event/receipt checks | Independent events can arrive out of order; this is not exactly-once transport |
| Two recruiters review the same application revision | Authorize the owner, validate transitions and atomically reject stale versions; UI reloads on 409 | PostgreSQL concurrency tests and two-tab employer demo | The losing reviewer must inspect the latest state and decide again |

For each demonstration, show the user-visible result, the relevant transaction
boundary and the assertion that proves it. Follow one request through its trace
when running the monitoring stack. Keep service credentials and personal data
out of recordings.

## Performance evidence, with the workload attached

The [existing report](evidence/2026-12-21-verification.md) records 3,600 measured
k6 requests, 360 warmups and zero failures on a 20,000-job/100-company fixture
with one API worker. A separate 50,000-row SQL experiment compares pagination
plans. Some concurrent cursor cases had higher p95 latency. Report those limits;
these bounded local experiments are not a production capacity estimate.

A useful next measurement keeps the fixture, machine, concurrency, query set and
warmup procedure fixed. Record p50/p95, errors and database work together. Choose
an improvement based on the observed bottleneck, then repeat the same workload.

## Additional design proposal: application review history

The UI can show current state, but a hiring team also needs to answer who changed
an application and when. An audit timeline would add a concrete business reason
for another system-design decision. This feature is not implemented yet.

1. Add immutable review records containing application ID, version, actor ID,
   previous/new status and server timestamp. Backfill must distinguish historical
   state from events actually observed; do not invent former actors/timestamps.
2. In the same transaction, update the application, append its audit record and
   append the notification outbox event. A failed transaction leaves none of
   those partial effects. A version conflict must not add a review record.
3. Define authorization and retention for history, including company ownership
   changes and deleted listings. Expose a bounded read for authorized actors and
   render a timeline with actual server data.
4. Verify concurrent reviews, duplicate retries, rollback on outbox/audit failure
   and access from unrelated accounts. Demonstrate the timeline after restart.

Acceptance evidence: each successful transition has one matching revision in
application state, audit history and emitted event; failed/stale transitions add
none. This audit table is not event sourcing: application rows remain authoritative.

## Delivery milestones

| Milestone | Finished when | Current status |
|---|---|---|
| Usable hiring demo | Applicant submits; owner reviews; status/inbox reflect the result | Implemented and browser-verified locally |
| Failure evidence | Reproducible outage, restart, duplicate and conflict demonstrations | Implemented; published local checkpoint in repository |
| External capture and private tracking | Capture before confirmation, review before Save, deduplicated retries and applicant-private records | Local MVP implemented; [verification boundaries](evidence/2026-12-30-extension.md) |
| Email-based tracking | Selected emails produce reviewed, deduplicated suggestions for private external records | Planned next; [processing flow and acceptance checks](system-design-roadmap.md#next-milestone-email-based-application-tracking) |
| Audit timeline | Atomic history, authorization and concurrency acceptance checks above pass | Proposed additional feature |
| Ranked search | Fixed relevance cases plus SQL/HTTP comparison; cursor contract handles rank order | Proposed; [design considerations](system-design-roadmap.md) |
| Persistent full-stack demo | HTTPS, real background delivery, secrets, restore procedure and documented operating cost | Pending; current public deployment is reduced |
| Peer validation | Record actual completed workflows, reproducible issues and fixes | [Protocol available](peer-testing.md); no new adoption claim |

## Interview explanation

Start with the hiring problem and one concrete failure. Draw the transaction and
delivery paths. Explain why PostgreSQL, an outbox and idempotent effects solve
that failure, where the guarantee ends, and which test demonstrates it. Then show
the browser result. Describe proposed features as proposals, not resume claims.
