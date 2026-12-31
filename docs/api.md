# API reference and examples

[Documentation index](README.md) · [Project overview](../README.md)

The running API's `/docs` and `/openapi.json` describe exact request/response
schemas. This guide is a readable endpoint map and walkthrough. Paths below use
`/v1`; probes and metrics remain unversioned. Start with [local setup](local-setup.md).

## Access and endpoints

Health and job/company reads are public. All job/company writes require a
bearer token. Members manage their own companies and those companies' jobs;
admins may manage any company/job. Missing/invalid credentials return 401;
authenticated callers without permission receive 403. Moving a job requires
permission on both its current company and destination company.

| Method | Path | Purpose | Success |
|---|---|---|---|
| GET | `/health` | Process health | 200 |
| GET | `/ready` | Database reachable and at the expected schema revision | 200 |
| GET | `/metrics` | Prometheus HTTP metrics; admin bearer token required | 200 |
| GET | `/v1/jobs` | Search and filter jobs: `q`, `company`, `company_id`, `remote`, `job_type`, `min_salary`, `sort`, `limit`, `offset`; total in `X-Total-Count` | 200 |
| GET | `/v1/jobs/feed` | Browse matching jobs by ascending ID using `after_id` and `limit`; returns `items` and `next_after_id` | 200 |
| GET | `/v1/jobs/{job_id}` | Retrieve a job | 200 |
| POST | `/v1/jobs` | Create a job | 201 |
| PUT | `/v1/jobs/{job_id}` | Replace editable job fields | 200 |
| PATCH | `/v1/jobs/{job_id}` | Update supplied fields only | 200 |
| DELETE | `/v1/jobs/{job_id}?version=N` | Soft-delete a job (applications kept) | 204 |
| GET | `/v1/jobs/deleted` | Admin only: soft-deleted jobs, newest first | 200 |
| POST | `/v1/jobs/{job_id}/restore?version=N` | Admin only: undo a soft delete | 200 |
| POST | `/v1/jobs/{job_id}/applications` | Apply to a job | 201 |
| GET | `/v1/jobs/{job_id}/applications` | Company owner or admin: list applications | 200 |
| GET | `/v1/applications/mine` | Your applications | 200 |
| GET | `/v1/applications/mine/summary` | Your applications with job/company display labels | 200 |
| GET | `/v1/jobs/{job_id}/applications/summary` | Owner/admin candidate summaries for one job | 200 |
| GET / PATCH | `/v1/applications/{id}` | Read or review an application | 200 |
| GET | `/v1/applications/{id}/resume` | Applicant, company owner or admin: download the resume | 200 |
| PUT / GET / DELETE | `/v1/resume` | Upload (PDF), download or remove your resume | 200 / 204 |
| POST / GET | `/v1/companies` | Create a company, or list a page of companies | 201 / 200 |
| GET | `/v1/companies/mine` | Your owned companies | 200 |
| GET / PUT / PATCH / DELETE | `/v1/companies/{id}` | Read, replace, update or delete a company with no jobs | 200 / 204 |
| POST | `/v1/auth/signup` | Register a member (optional email) | 201 |
| POST | `/v1/auth/login` | Password-grant form login, returns access and refresh tokens | 200 |
| POST | `/v1/auth/refresh` | Rotate a refresh token | 200 |
| POST | `/v1/auth/logout` | Sign out all sessions | 204 |
| GET | `/v1/auth/me` | The authenticated user | 200 |
| PUT | `/v1/auth/me/email` | Set your email (current password required) | 200 |
| POST | `/v1/auth/password-reset/request` | Email a reset link; same answer for unknown addresses | 202 |
| POST | `/v1/auth/password-reset/confirm` | Set a new password with the link token | 204 |
| GET | `/v1/notifications` | Your inbox | 200 |
| PATCH | `/v1/notifications/{event_id}/read` | Mark an item read | 200 |
| GET / POST | `/v1/external-applications` | List your private tracked roles or create one; optional `Idempotency-Key` on create | 200 / 201 |
| GET / PUT | `/v1/external-applications/{id}` | Read or replace your tracked role; PUT requires current `version` | 200 |
| DELETE | `/v1/external-applications/{id}?version=N` | Permanently remove your tracker record; does not withdraw the employer application | 204 |
| POST / GET | `/v1/email-imports` | Import raw `.eml` bytes or list your private review receipts | 201 or duplicate 200 / 200 |
| GET | `/v1/email-imports/{id}` | Preview and match your existing external roles; optional `search` | 200 |
| POST | `/v1/email-imports/{id}/confirm` | Confirm target/status using import and application versions | 200 |
| POST | `/v1/email-imports/{id}/dismiss` | Dismiss a pending suggestion using its version | 200 |
| DELETE | `/v1/email-imports/{id}?version=N` | Delete an imported preview/review receipt without undoing application state | 204 |

Every `/v1` path also answers without the prefix. Over the rate limit the API returns `429` with `Retry-After`.

## External tracker contract

Unlike public jobs and company-owned applications, external records are private
to their creator. Another admin or employer receives 404 for a record they do
not own. Private responses use `Cache-Control: no-store`.

Create with `company`, `role` and an HTTP(S) `job_url`. Optional fields include
`location`, `status`, `applied_on`, `notes`, `source` and `submission_detected`.
Allowed statuses are `saved`, `applied`, `assessment`, `interview`, `offer`,
`rejected` and `withdrawn`; the default is `saved`. List results are newest first,
with `limit` (1–100, default 20), `offset` and optional `status` filtering.

PUT uses the create fields plus the current `version`; source/detection
provenance is preserved. Missing optional mutable fields take their defaults,
so this is a replacement, not PATCH. Normalized company/role/canonical URL
identity prevents duplicates for the same owner. Stale edits/deletes and
duplicate roles return 409. The server never fetches the supplied job URL.
See [capture, retry and privacy details](extension.md).
Selected emails use a separate [import/review contract](email-tracking.md#api-and-implementation).

## Example requests

The following Bash examples use the documented `/v1` paths and fictional data.

```bash
BASE=http://127.0.0.1:8001

# Sign up and log in
curl -X POST $BASE/v1/auth/signup -H 'Content-Type: application/json' \
  -d '{"username":"alice","password":"a long passphrase 2026"}'
TOKEN=$(curl -s -X POST $BASE/v1/auth/login -d 'username=alice&password=a long passphrase 2026' | jq -r .access_token)

# Create a company, then use its actual returned ID
COMPANY_ID=$(curl -s -X POST $BASE/v1/companies -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Fictional Acme"}' | jq -r .id)
curl -X POST $BASE/v1/jobs -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "$(jq -n --argjson company_id "$COMPANY_ID" \
    '{title:"Backend Engineer",company_id:$company_id,location:"Remote",remote:true,
      job_type:"full_time",salary_min:900000,salary_max:1500000}')"

# Search: remote full-time jobs matching "backend", highest pay first
curl -i "$BASE/v1/jobs?q=backend&remote=true&job_type=full_time&sort=-salary_max&limit=10"
```

These examples require Bash, curl and jq; use Swagger on Windows if those tools
are unavailable. Use the returned job ID and current version for subsequent
writes. A delete is soft; admin restoration also requires the latest version.
See the [concurrency walkthrough](concurrency.md) for stale-write examples.

## Sign in through Swagger

1. Use `POST /v1/auth/signup` with a username and password. Usernames are normalized
   to lowercase and allow 3–50 letters/digits/underscores. Passwords must contain
   15–128 characters. Signup always creates a member; role/owner fields are rejected.
2. Click **Authorize** in `/docs`, enter that username/password, and authorize.
   Swagger calls `/v1/auth/login` using form fields and `grant_type=password`.
3. Call `/v1/auth/me`, create your company, then create jobs using its ID. Company
   ownership is assigned by the server. Public responses do not expose owner IDs.

For direct clients, `/v1/auth/login` accepts form data rather than a JSON body:
`grant_type=password`, `username`, and `password`. Send the returned token as
`Authorization: Bearer <access_token>`. The token response includes `expires_in`.

## Existing data and administrator access

Migration 0005 preserves existing jobs/companies with unassigned company owners.
Only admins may manage those legacy records. Signup cannot claim a legacy
company or grant admin privileges. To create your first admin locally:

```powershell
python -m workwise.cli.manage_users create-admin workwise_admin
```

The command uses migration credentials, prompts privately for a password and
confirmation, and creates a new admin username. It never promotes an existing
signup or prints/stores a plaintext password. Log in with that admin through
Swagger to manage legacy data. See [authentication and authorization](auth.md).

## Job and company bodies

First create a company using `POST /companies` (example below), or retrieve
one using `GET /companies`. Use its actual returned ID in this `POST /jobs` body:

```json
{
  "title": "Python Backend Intern",
  "company_id": 1,
  "location": "Remote",
  "description": "Build APIs using FastAPI and PostgreSQL"
}
```

Missing jobs return `404` with `{"detail": "Job not found"}`. Invalid inputs
return `422`. Title and location must be nonempty strings. `company_id` must
be a positive JSON integer referring to an existing company; a nonexistent
company returns `404` with `{"detail": "Company not found"}`. Description may
be omitted or null. Responses include both `company_id` and the current company
name as `company`.

Job and company responses include `version`, starting at 1. PUT/PATCH require
the version from the last read in their JSON body; DELETE requires
`?version=<last-read-version>`. A stale version returns 409 without overwriting
the newer row. Missing or invalid versions return 422. POST assigns version 1
and rejects a client-supplied version.

Job PUT also requires title, company_id, and location; omitting description
clears it. PATCH preserves omitted business fields. For example,
`{"version": 1, "description": null}` clears description when the current
version is 1. Explicit nulls for title/company_id/location and unknown keys are
rejected. Every successful PUT/PATCH advances the version once, including a
version-only PATCH or identical field values. An empty `{}` PATCH returns 422.
See [concurrent updates and the HTTP demo](concurrency.md).

Job writes use `company_id`: the old `company`
text key is rejected with `422`, including when supplied alongside `company_id`.
POST and PUT now also reject unknown fields. PATCH can move a job to another
existing company by supplying its `company_id` and current `version`.

`GET /jobs` accepts `limit` (default 20, minimum 1, maximum 100) and `offset`
(default 0, minimum 0). Example: `/jobs?limit=2&offset=1` skips the first row
and returns up to two jobs. Offsets count rows, not job IDs. The response
remains a JSON array. Invalid pagination values return 422; an offset beyond
the available rows returns an empty array. The default response is now bounded
at twenty rows, so clients must request subsequent pages for larger datasets.

Add `company` for an exact, case-sensitive company-name filter, for example
`/jobs?company=WorkWise&limit=2&offset=1`. Filtering happens in PostgreSQL before
pagination: offset counts matching rows. Omit company for all companies, or
receive an empty array if nothing matches. `company=` is invalid (422). Quotes,
percent signs, and underscores are treated as literal characters, not SQL or
wildcard syntax. Company values are passed as bound SQL parameters.

Filter directly by ID with `/jobs?company_id=1`. The ID must be positive; an
unknown ID produces an empty list. If both `company` and `company_id` are
supplied, both must match. Both filters run before pagination.

Example `POST /companies` body:

```json
{
  "name": "WorkWise",
  "description": "A job management platform"
}
```

Company names must contain a non-whitespace character and be at most 200
characters. Names are case-sensitive and are not trimmed. Description is
optional; unknown request keys are rejected. An identical name returns `409`
with `{"detail": "Company name already exists"}`. Missing companies return
`404`; invalid input returns `422`. Company lists accept the same pagination
bounds as job lists. Creating a company does not create jobs. PostgreSQL
rejects deleting a company while jobs reference it; deleting a job keeps its
company. `DELETE /companies/{company_id}` returns `409` with
`{"detail": "Company has jobs and cannot be deleted"}` while any jobs remain
linked. Otherwise it returns an empty `204` response. Missing companies return 404.

Company PUT requires `name` and current `version`; description defaults to null,
clearing an omitted description. PATCH requires current `version`, preserves
omitted business fields, accepts `description: null` to clear description, and
rejects explicit null for name. Both reject invalid names and unknown fields.
Renaming to an existing exact name returns 409 without changing either field.
Renaming a company keeps its ID and jobs' company IDs unchanged; job responses
and name filters immediately use the new name on subsequent requests.
See [Company notes](companies.md).
