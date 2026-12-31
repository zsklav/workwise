# Local setup

[Documentation index](README.md) · [Project overview](../README.md)

Run all commands from the repository root unless a step explicitly changes
directory. Docker Compose is the recommended full-stack setup. A native API
installation requires PostgreSQL roles and database configuration first.

## Docker setup

Install/start Docker Desktop with Linux containers first. On a fresh clone,
generate a separate private configuration once, then start the stack:

```powershell
python -m scripts.docker.create_env
docker compose --env-file .env.docker up --build --detach --wait
```

If `.env.docker` already exists, run `python -m scripts.docker.create_env --add-missing`
to append new broker/worker keys while preserving existing credentials.
For an already-running stack, follow the [controlled inbox/tracing upgrade](notifications-tracing.md#schema-upgrades-and-rollout)
to stop old consumers before enabling v2 events.
Docker uses separate database volumes, independent of the native
PostgreSQL setup below. Existing local jobs are not copied into it. Your native
API can keep using port 8000; Docker docs are at <http://127.0.0.1:8001/docs>.
The web app is at <http://127.0.0.1:8001/app/>; create an account there.

Compose waits for PostgreSQL health, runs migrations and runtime grants, then
starts the API as UID 10001. The API receives runtime credentials only; migration
credentials are restricted to operator services. To create a Docker admin:

```powershell
docker compose --env-file .env.docker run --rm admin
```

The tool privately prompts for a password for `workwise_admin`. Signup/Authorize
also work normally for members in this fresh stack. To stop while retaining data:

```powershell
docker compose --env-file .env.docker down
```

Keep `.env.docker` together with the volume: initialization passwords only apply
when the PostgreSQL volume is empty. See [Docker and CI notes](docker-ci.md)
for upgrades, isolation, and verification details.

## Native Python and PostgreSQL

The examples below use Windows PowerShell. Install Python and a running
PostgreSQL server first. Clone once; if already inside the repository, skip the
first two commands. Copy the environment example only for a fresh configuration.

```powershell
git clone https://github.com/zsklav/workwise.git
cd workwise
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Edit `.env` locally with your database passwords. `DB_USER` is the runtime user;
`MIGRATION_DB_USER` is the schema-management user. `.env` is ignored by Git.
Generate a signing secret locally and put it in `JWT_SECRET` in `.env`:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Keep this value private and stable across restarts. The API rejects missing,
short, or example placeholder secrets. Access tokens expire after 30 minutes
by default (`ACCESS_TOKEN_EXPIRE_MINUTES`). Migration commands do not require
the JWT configuration.

### Fresh PostgreSQL databases

These commands are for a new local installation. If you already have the
WorkWise databases and roles, keep them and skip their creation.

Open `psql` as the PostgreSQL administrator, connected to the `postgres` database.
If `psql` is not on PATH, use its full installation path. For PostgreSQL 17:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -h localhost -p 5432 -U postgres -d postgres
```

Run these inside `psql`, setting passwords interactively:

```sql
CREATE ROLE workwise_app LOGIN;
\password workwise_app
CREATE ROLE workwise_migrator LOGIN;
\password workwise_migrator

CREATE DATABASE workwise OWNER workwise_migrator;
CREATE DATABASE workwise_test OWNER workwise_app;
\connect workwise

GRANT CONNECT ON DATABASE workwise TO workwise_app;
GRANT USAGE ON SCHEMA public TO workwise_app;
GRANT USAGE, CREATE ON SCHEMA public TO workwise_migrator;
```

Exit with `\q`. After filling both passwords in `.env`, run migrations from
PowerShell:

```powershell
python -m scripts.database.migrate
python -m alembic current
python -m alembic check
```

The migration runner upgrades the schema and applies the complete runtime grants,
including sessions, applications, external tracking and resume metadata. Keep this
command as the source of truth instead of copying an older partial grant list.
It uses the migration credentials from `.env`; the API uses the runtime role.

An existing manually created schema needs review and a matching baseline before
upgrades. Do not blindly stamp an unknown database. `workwise/cli/baseline_db.py` documents
the project's original adoption of revision `0001`; it is not a generic reset
or initialization command. See [migration notes](migrations.md).

### Start the API

```powershell
python -m uvicorn workwise.api.main:app --reload --no-access-log --no-proxy-headers
```

- API docs: <http://127.0.0.1:8000/docs>
- Health: <http://127.0.0.1:8000/health>
- Jobs: <http://127.0.0.1:8000/v1/jobs>

`--reload` is for local development. Database rows persist across app restarts.
`--no-access-log` avoids duplicate raw URL logs; WorkWise emits its own JSON
request records without query strings, credentials, or bodies. Docker already
uses this flag. Responses include a new `X-Request-ID` that matches their log.

## Browser UI and extension

For a native setup, follow [frontend development and production builds](frontend.md).
Docker builds and serves the UI automatically at <http://127.0.0.1:8001/app/>.
Create an account through the UI; there is no shared default member password.

The [extension guide](extension.md) covers installation, connection, fictional
capture/confirmation pages and the private external tracker.

## Common setup problems

| Symptom | Check |
|---|---|
| Python module or `.venv` path not found | Run from the cloned `workwise` directory; create/install the virtual environment before using its Python. |
| `.env.docker` missing | Generate it from the repository root with `python -m scripts.docker.create_env --add-missing`. |
| Connection refused on port 8001 | Start Docker Desktop and the Compose stack; inspect `docker compose --env-file .env.docker ps` and API logs. |
| Database login fails after editing `.env.docker` | Existing volumes retain their original passwords. Keep the matching environment file; changing it does not rotate database credentials. |
| UI or external tracker shows the old build | Follow the [code/schema upgrade procedure](docker-ci.md#commands), then reload the browser. |
| Fixture page on port 8766 is unavailable | Start the separate fixture HTTP server described in the [safe local demo](extension.md#safe-local-demo). |

Keep existing data volumes when stopping a personal stack. Interruption demos
and load fixtures have separate [verification prerequisites](verification.md).
