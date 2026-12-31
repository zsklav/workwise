# WorkWise web UI

React/TypeScript, Vite and plain CSS. The production build is static content
served by FastAPI at `/app/`; it does not need a Node server in production.

With the API running on port 8000:

```powershell
npm ci
npm run dev
```

Open <http://127.0.0.1:5173/app/>. Vite proxies `/v1` to the API; set
`WORKWISE_DEV_API` before starting Vite if using another backend origin.

| File | Responsibility |
|---|---|
| `src/main.tsx`, `src/App.tsx` | Bootstrap, hash navigation, session-aware layout and shared feedback. |
| `src/api.ts`, `src/types.ts` | HTTP requests, in-memory tokens/refresh and shared API shapes. |
| `src/Auth.tsx` | Login and signup forms. |
| `src/Jobs.tsx` | Public job search, detail and application submission. |
| `src/Dashboards.tsx` | WorkWise applications, employer workflows and notification inbox. |
| `src/ExternalTracker.tsx` | Private off-platform applications, status/notes and versioned edits. |
| `src/EmailImports.tsx` | Selected-email upload, match selection, explicit review and import history. |
| `src/external.ts` | Shared external-application types and status labels. |
| `src/ui.tsx`, `src/styles.css` | Shared UI helpers, theme and responsive layout. |
| `src/*.test.*` | API-client, UI-workflow, external-tracker and extension-module tests. |

Run `npm test` for the shared frontend/extension suite and `npm run build` for
the TypeScript check and production output in ignored `dist/`. The extension
itself is buildless and lives in [`../extension/`](../extension/README.md).

For setup, session behavior, decisions and the demo script, read the
[frontend guide](../docs/frontend.md). For the complete stack, start with the
[project README](../README.md).
