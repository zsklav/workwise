# System design roadmap

The existing project already demonstrates transactions, optimistic concurrency,
idempotency, asynchronous delivery, retries/DLQ, independent notification storage,
load experiments, backups and observability. More services alone would not show
better engineering. Add one measured improvement at a time. Everything below is
proposed, not an implemented feature or a resume claim.

| Order | Addition | Problem it addresses | Evidence needed before claiming it |
|---|---|---|---|
| 1 | Email-based application tracking | External applications currently need manual status updates after browser capture | Consent, owner isolation, repeat-import deduplication, distinct-role matching, review of uncertain results and out-of-order update checks |
| 2 | PostgreSQL full-text search with a GIN index and explicit ranking | Current substring search does not rank by relevance | Fixed query/relevance examples, EXPLAIN ANALYZE and repeated before/after latency on the same dataset |
| 3 | Private object storage for resumes | Local files are not shared between API hosts and may disappear on redeploy | Two independent API containers can upload/read the same object; authorization, size/type validation, expired-link and orphan-cleanup tests |
| 4 | Cache frequently read public data, only if profiling justifies it | Repeated identical public reads may spend unnecessary DB work | Hit ratio, database query counts and p50/p95 before/after; bounded staleness, invalidation, stampede and cache-outage tests |
| 5 | A persistent full-stack deployment | The public API-only demo cannot demonstrate background delivery | HTTPS applicant-to-employer flow, inbox delivery, worker restart, restore drill and a documented monthly cost |

## Next milestone: email-based application tracking

The extension-first MVP already captures a role and lets its owner save it to a
private external tracker. Email ingestion would extend that same tracker with
confirmation and status-update suggestions. It is not implemented yet.

Start with explicit `.eml` selection so users choose which messages to import
without connecting an entire mailbox. Add forwarding only after defining how
an inbound destination is bound to a verified WorkWise account and protected
against unwanted imports. Gmail/Outlook connections are a later, opt-in phase
with the narrowest supported access, revocable credentials and a disconnect flow.

### Proposed processing flow

1. Authenticate the owner and validate bounded message size/type. Parse message
   text without executing HTML, opening attachments or fetching remote links.
   An email's content or apparent sender alone does not authorize a status change.
2. Record a per-owner import receipt and content fingerprint so repeated messages
   and retries do not create duplicate effects. Preserve extraction provenance
   without putting message bodies or credentials in logs.
3. Extract a suggested company, role, application reference, date and status.
   Prefer a known application reference or established thread mapping. Use role
   and company as supporting evidence; company alone must never merge applications.
   Provider-specific parsing can come first; an LLM is optional, not required.
4. Put uncertain or conflicting matches into a review queue. For the first version,
   preview every proposed create/update and require user confirmation. Retain the
   original source and received/event timestamps in a private event history;
   delayed messages must not roll back a newer confirmed state.
5. Apply an accepted suggestion, its receipt and history atomically, with the
   existing ownership and version checks. Reprocessing after a crash must not
   apply the same accepted suggestion twice. External records stay separate from
   public jobs/companies and WorkWise's internal hiring applications.
6. Offer follow-up reminders and editable drafts based on the user's chosen date.
   Do not infer phone calls or send messages automatically.

Define deletion and retention for raw imports, extracted metadata and history.
Keep any future mailbox credentials server-side and encrypted at rest; disconnect
must stop imports and revoke/delete stored credentials. Mailbox connection is not
a prerequisite for using the browser extension or manual tracker.

### Acceptance evidence

- Reimporting a message, retrying after a crash and receiving duplicate deliveries
  produce one accepted effect for that owner.
- Two roles at the same company, forwarded messages with missing identifiers and
  ambiguous updates remain separate or require review.
- Delayed/reordered messages and concurrent manual edits preserve the latest
  confirmed state; version conflicts require a fresh review.
- Another account cannot read imported messages, suggestions, history or tracker
  records. Deletion, retention and a future mailbox disconnect are demonstrated.
- A fictional confirmation and later interview email can be imported, reviewed
  and linked to one existing browser-captured application, with visible provenance.

## Search: a separate measured experiment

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
