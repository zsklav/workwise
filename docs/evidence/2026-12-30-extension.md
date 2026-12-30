# Extension-first MVP verification, 30 December 2026

Local working-tree verification; this is not a public deployment, Web Store
release or proof of compatibility with every third-party application site.

| Check | Result |
|---|---|
| Full backend suite on isolated PostgreSQL 17.6 | 518 passed, zero failures/errors/skips |
| Frontend/extension suite | 25 tests across four files |
| TypeScript and Vite production build | Passed |
| Ruff and JavaScript syntax checks | Passed |
| Runtime extension archive | Eight allowlisted files; member bytes checked against source |

Backend tests cover current-user privacy, including other admins; strict input
validation; canonical URL/role deduplication; stable-key replay; version conflicts;
independent concurrent creators; and migration preservation. Migration `0016`
adds the external table after the existing schema head. Runtime grants and the
backup table inventory include the new table.

Extension tests execute the actual parser and worker modules with simulated
Chrome APIs. They cover both fictional ATS-style fixtures, hidden/failed/unrelated
confirmation messages, URL cleanup, same-tab/same-role receipt correlation,
generic-page capture without reading input answers, trusted-message boundaries,
expired-draft cleanup, account isolation, and same-key retry after a worker restart.

A separate integration check ran the actual worker module against a real local
FastAPI/PostgreSQL instance: login, metadata capture, confirmation, Save, repeated
Save and switching accounts all passed. Browser-specific permission/storage APIs
were simulated for that worker integration, not exercised in an installed Chrome
extension.

Browser checks used fictional accounts in that isolated API: the worker's saved
record appeared in the web tracker, status/notes edits persisted, filtering and
manual creation worked, and a different account had an empty private tracker.
Desktop/mobile layouts were inspected and the mobile document remained within
the effective viewport width. No user's existing database/accounts were changed.

Unpacked installation, actual Chrome permission prompts and live Greenhouse/Lever
markup compatibility are separate manual checks. No real third-party job
application was submitted. [Setup and fictional demo](../extension.md) give those steps.
The review API and temporary PostgreSQL cluster were stopped and removed.

### Follow-up: maintainer's installed-extension smoke check

After the isolated checks, the maintainer loaded the unpacked extension in Chrome,
captured the fictional Northwind Labs role, selected Save to WorkWise and verified
that Backend Intern appeared in the Docker-backed external tracker. The visible
record had Browser capture provenance and Saved status. This confirms the manual
capture/save/display path; it does not establish live ATS compatibility or prove
that automatic submission detection changed the record to Applied.

The local JUnit output is under ignored `performance-results/extension-review/`.
Re-run `python -m pytest -q --tb=short` with the dedicated test database, then
`npm test` and `npm run build` from `web/`. Browser/extension installation checks
are separate from those automated tests.
