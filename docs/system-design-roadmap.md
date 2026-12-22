# System design roadmap

The existing project already demonstrates transactions, optimistic concurrency,
idempotency, asynchronous delivery, retries/DLQ, independent notification storage,
load experiments, backups and observability. More services alone would not show
better engineering. Add one measured improvement at a time. Everything below is
proposed, not an implemented feature or a resume claim.

| Order | Addition | Problem it addresses | Evidence needed before claiming it |
|---|---|---|---|
| 1 | PostgreSQL full-text search with a GIN index and explicit ranking | Current substring search does not rank by relevance | Fixed query/relevance examples, EXPLAIN ANALYZE and repeated before/after latency on the same dataset |
| 2 | Private object storage for resumes | Local files are not shared between API hosts and may disappear on redeploy | Two independent API containers can upload/read the same object; authorization, size/type validation, expired-link and orphan-cleanup tests |
| 3 | Cache frequently read public data, only if profiling justifies it | Repeated identical public reads may spend unnecessary DB work | Hit ratio, database query counts and p50/p95 before/after; bounded staleness, invalidation, stampede and cache-outage tests |
| 4 | A persistent full-stack deployment | The public API-only demo cannot demonstrate background delivery | HTTPS applicant-to-employer flow, inbox delivery, worker restart, restore drill and a documented monthly cost |

## Search: a concrete first experiment

Use a representative fixture and a fixed set of queries. Define whether words
must match, how title/description/location contribute to rank, and the language
configuration. Add a stored search document and index in a migration, including
legacy-row backfill and update behavior. Rank with an ID tie-breaker. Do not reuse
the ascending-ID feed cursor for a ranked list without designing a cursor for
that order. Keep existing substring behavior compatible or expose a separate
search contract. Measure read gains against write cost and index size.

Start within PostgreSQL. Elasticsearch/OpenSearch would require an additional
indexing pipeline, a reindex procedure and a staleness contract; introduce it only
if measured requirements exceed the simpler design.

## Resume storage: a correctness improvement

Add an object-store interface with private objects and opaque keys. Keep metadata
and access checks in the business service. Validate uploads server-side and
define retention/deletion behavior. Short-lived download links can be minted only
after existing applicant/owner/admin authorization. Handle the non-atomic boundary
between database commit and object upload with reconciliation, rather than
assuming a SQL transaction includes object storage. Storage changes do not add
malware scanning by themselves.

## Caching: make the tradeoff visible

Profile public job detail or company reads first. If repeated identical reads are
material, use cache-aside with a bounded TTL and normalized keys. Private
applications, candidate notes, sessions and inbox data should not enter a shared
public cache. Define what a stale/deleted job may display and always recheck the
authoritative database before accepting an application. Combine invalidation with
TTL recovery, suppress simultaneous fills, and fall back to PostgreSQL when the
cache is unavailable. Document the accepted stale window and test it.

## Interview framing

For each addition, explain the trigger, the simpler alternative, the selected
tradeoff, the failure path and measured result. The new React UI already makes
the current distributed-system behavior visible to an applicant and employer.
Avoid claiming production scale, high availability or user adoption from local
benchmarks alone.
