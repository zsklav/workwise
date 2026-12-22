# Reproduce WorkWise verification

These commands produce inspectable evidence for the API, database queries and
background event delivery. Run them from the repository root with the Python
virtual environment active. Native benchmarks use only `workwise_test`; the
recovery demonstration intentionally interrupts services on a disposable stack.

The [21 December checkpoint](evidence/2026-12-21-verification.md) contains the
measured results and links to generated aggregate JSON, including the unfavorable
concurrent cursor observations.

## Automated behavior checks

```powershell
python -m pytest -q --tb=short
python -m ruff check workwise scripts tests migrations
```

PostgreSQL must be reachable and the dedicated test database must satisfy the
existing [test isolation requirements](testing.md). Do not run the suite and a
benchmark against that same database concurrently.

## PostgreSQL query benchmark

```powershell
python -m scripts.performance.query_plan --rows 50000 --companies 100 --repeats 7
```

The report is `performance-results/query-plan.json`. It records the PostgreSQL
version, fixture size, plans, returned IDs, median execution time and root buffer
accesses. Tables are temporary. Both index phases verify that deep offset and
cursor queries return the same final 20 IDs.

This is warmed `EXPLAIN ANALYZE` work on a simplified schema. It excludes the
API's total-count query and soft-delete predicate, and is not an HTTP latency
measurement. Read [the full measurement protocol](performance.md) before quoting
the results.

## k6 load tests

Install an official [Grafana k6 release](https://github.com/grafana/k6/releases),
then check `k6 version`. An existing executable can be selected with
`--k6-binary C:/path/to/k6.exe`; no global installation is required.

```powershell
$env:API_IP_LIMIT = '100000'
python -m scripts.performance.run --engine k6 --rows 20000 --requests 100 --clients 1 8 --repeats 2 --warmup 10
```

The increased IP budget applies to this benchmark process environment. A normal
API deployment should use its configured rate limit. A `429` is a failed load
request, not a reason to silently retry or discard a latency sample.

The runner seeds a uniquely owned synthetic fixture, starts a temporary native
API process, logs in once, and runs the same nine scenarios used by the HTTPX
runner: job detail, first-page lists, company filters, matching deep offset/cursor
pages, and authenticated creates. It removes only its own fixture afterward.
Native mode checks outbox counts but does not run the notification pipeline.

Each measured k6 round uses bounded shared iterations: one HTTP request per
iteration, with 1..32 virtual users and no think time. Warmup runs in a separate
k6 process; it warms server-side state, while measured client connections start
fresh. Setup/login and warmup are excluded from measured requests. All read
scenarios finish before the create scenario changes the fixture.

`performance-results/k6/http.json` and `http.md` contain p50/p95/p99/max latency,
attempted and successful requests/s, response failures and status counts. k6's
wall-time samples have integer-millisecond resolution, and its Trend percentile
interpolation differs from HTTPX's nearest-rank percentiles. Do not treat two
engines' numbers as a controlled before/after performance improvement.

Correctness checks cover status, page ordering, company filtering, exact deep-page
IDs and terminal cursors. Gates require zero failed requests and the full request
budget. There is no universal latency threshold or production capacity claim.
HTTP codes outside the explicitly tracked set are grouped as `other`; connection
failures are `transport_error`. Responses with invalid JSON/content count as
failures even when HTTP status is 200.

The driver passes only the load-test token and workload data to k6, keeping
database credentials out of its environment. Reports export aggregates without
request/response bodies or bearer tokens. Usage reporting and automatic extension
resolution are disabled. Workload dispatch is limited to loopback or the
disposable Docker API host. Run the Python driver rather than invoking `k6.js`
with hand-written environment settings.

The original HTTPX runner remains available:

```powershell
python -m scripts.performance.run --rows 20000 --requests 100 --clients 1 8 --repeats 2 --warmup 10
```

Its outputs remain `performance-results/http.json` and `http.md`.

## RabbitMQ outage and recovery

Start Docker Desktop with Linux containers. Use a fresh Compose project to keep
the demonstration's volumes separate from an existing development stack:

```powershell
python -m scripts.docker.create_env --add-missing
$env:COMPOSE_PROJECT_NAME = 'workwise-evidence-demo'
docker compose --env-file .env.docker up --build --detach --wait --wait-timeout 240
python -m scripts.smoke.distributed --allow-service-interruption
```

Host ports must be available. Do not reuse the example project name if it already
identifies a stack you need. The Python script inherits `COMPOSE_PROJECT_NAME`,
so all stop/start/replay operations address the same demonstration project.

The script verifies an offline worker, broker outage with a pending outbox event,
restart recovery, duplicate delivery, notification-database failure with bounded
retries, DLQ quarantine, replay and runtime permission boundaries. It requests
service restart in `finally`. Data and volumes are retained for inspection.

`performance-results/distributed-recovery.json` records completed assertions,
timestamps, overall pass/fail, restart-request status and a sanitized error type
on failure. A partial list on a failed run is not a successful recovery result.
`service_restart_requested` means Compose accepted start, not that every service
passed a later health check. CI saves this report even when the smoke step fails.

Inspect the stack, then stop it while retaining its volumes:

```powershell
docker compose --env-file .env.docker ps
docker compose --env-file .env.docker down
Remove-Item Env:COMPOSE_PROJECT_NAME
```

The [architecture](architecture.md) explains the transaction and acknowledgement
boundaries. [Distributed-systems notes](distributed-systems.md) describe delivery
guarantees and the single-broker/storage limits.

## Evidence and real testers

Keep raw reports private until reviewed for accidental identifying data. Publish
selected aggregates with fixture/configuration, revision, environment and limits;
never substitute a hand-edited result for a generated run. A reproducible local
load test does not establish production traffic or an uptime history.

For college peers trying the project, use the [peer-testing walkthrough](peer-testing.md)
and retain the actual observations or issue links. Do not invent user counts,
reviews, retention or adoption metrics.
