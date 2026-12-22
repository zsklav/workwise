# Local verification on 21 December 2026

This checkpoint combines a native PostgreSQL test/benchmark run, k6 HTTP load, and a separate disposable Docker recovery demonstration. The API had one worker; the test fixture and results are development observations, not a production capacity claim. Docker build/recovery activity overlapped part of native verification on this shared host.

Base revision: `3a40931964b681399a4fed681c3a4757b051a4f0` with uncommitted verification changes. [Generated aggregate evidence](2026-12-21-verification.json) includes source-file fingerprints and every measured k6 round. [Reproduction commands](../verification.md) describe setup and limits.

## Completed checks

- 495 automated tests passed; zero errors, failures or skips.
- k6 v2.4.0 completed 3,600 measured requests and 360 warmup requests on 20,000 jobs across 100 companies. Zero response/transport/validation failures were recorded.
- All 440 measured/warmup creates produced their expected outbox events. Native mode does not measure notification delivery.
- Ten recovery assertions passed in real containers: worker outage/restart, broker outage/outbox recovery, deduplication, notification-database outage/retries/DLQ, replay, invalid-event quarantine and runtime permission boundaries.
- Temporary native PostgreSQL and the disposable Compose project were stopped and removed after verification.

## k6 pagination observations

Each row shows the two measured repeats. Warmup runs were separate k6 processes; client connections start fresh. Offset responses include a count query, cursor responses use a different response shape. All deep-page scenarios check the same expected fixture IDs.

| Scenario | Clients | p95 ms range |
|---|---:|---:|
| deep_offset | 1 | 34.00–34.05 |
| deep_offset | 8 | 134.65–163.30 |
| deep_cursor | 1 | 12.00–13.00 |
| deep_cursor | 8 | 188.80–202.30 |
| company_deep_offset | 1 | 17.05–17.15 |
| company_deep_offset | 8 | 99.60–152.00 |
| company_deep_cursor | 1 | 11.00–12.05 |
| company_deep_cursor | 8 | 160.05–168.30 |

Single-client cursor p95 was lower, while eight-client cursor p95 was higher in both matching deep-page comparisons. This run does not isolate the cause of the concurrency behavior or establish a universal cursor speedup.

## SQL observations

50,000 temporary jobs, 100 companies, seven repetitions, warmed EXPLAIN ANALYZE with the composite company/ID index. All paired cursor/offset queries returned the same final 20 IDs.

| Query | Median execution ms | Root buffer accesses |
|---|---:|---:|
| unfiltered_deep_offset | 84.223 | 1501 |
| unfiltered_deep_cursor | 0.170 | 4 |
| company_deep_offset | 1.856 | 504 |
| company_deep_cursor | 0.187 | 23 |

These SQL queries omit the API count query and soft-delete predicate. Buffer accesses include root-level hits/reads and are not physical disk I/O counts. They cannot be substituted for HTTP latency results.

## Recovery evidence

Each name below was appended only after its assertion completed. The saved JSON records UTC start/end timestamps and the final service restart request.

- event_queued_with_worker_offline
- worker_restart_delivers_event
- business_write_during_broker_outage
- broker_restart_drains_outbox
- duplicate_event_has_one_receipt
- database_outage_reaches_dlq_after_retries
- database_recovery_has_no_partial_receipt
- operator_replay_delivers_recovered_event
- invalid_message_quarantined
- worker_credentials_and_database_permissions

Classic durable RabbitMQ queues on one broker do not provide broker HA or a guarantee against lost broker storage. Delivery remains at least once, with idempotent notification-database effects.
