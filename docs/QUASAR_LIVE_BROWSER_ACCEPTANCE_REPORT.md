# QUASAR live browser acceptance

## Final Security, Administration & Runtime Acceptance

**Status:** **TECHNICAL RUNTIME BLOCKERS RESOLVED — CONDITIONAL ON DEPLOYMENT SECRETS & HUMAN APPROVALS**  
**Target Database:** `quasar_dev`, schema `quasar` (preserved; `quasar_phase04_validation` / `quasar_q04` untouched).

| Area | Status | Evidence |
|---|---|---|
| Application security & full backend suite | **PASS** | `cd backend; npm run typecheck` (exit `0`) and `npm test` (exit `0`, **41/41 passed** including `bootstrap-admin.test.ts`, `phase4-auth-admin.test.ts`, `phase5-events-conditions.test.ts`, `phase6-7.test.ts`, `sse-transport.test.ts`, `analytics-contract.test.ts`). Verified password hashing (`scrypt`), HMAC session tokens, key rotation, CSRF + exact Origin checks, rate limiting, 5-attempt lockout, `If-Match` optimistic locking, RBAC (5 roles), `SECURITY DEFINER` fixed `search_path`, and `42501` privilege denials on `quasar_dev`. |
| Admin Dashboard implementation | **PASS** | Implemented `frontend/src/data/adminApi.ts` and `frontend/src/components/AdminDashboardPage.tsx`, wired `'admin'` into `useCampusStore.ts` and `App.tsx`. Includes real `/auth/login`, `/auth/me`, `/auth/logout`, permission-aware tabs, live Revisions/Analytics, Conditions, Announcements, Events, Audit Logs, and Admin Users views/actions with `X-CSRF-Token`, `If-Match`, `401`/`403` handling, and zero mock data. Added `frontend/test/admin-dashboard.test.ts`. |
| Live SSE revision delivery | **PASS** | Verified end-to-end against `quasar_dev` over HTTP `GET /api/v1/events/stream`: authenticated `createTemporaryCondition` + `cancelTemporaryCondition` delivered live `event: outbox` frames (`id: 37`, `conditions:created`, `rev: 12`; `id: 38`, `conditions:cancelled`, `rev: 13`) to the connected SSE stream. |
| Synthetic research records (`QUASAR-ACCEPTANCE-20261220`) | **PASS** | Read-only query on `quasar_dev` confirmed `quasar.research_observations` (`fcc959bd-92b5-45cc-bb9f-afd177cd4399`) and `quasar.usability_test_sessions` (`83c6a847-459f-4c9e-b72a-f420a5b9ddd1`) exist with explicit synthetic test markers; baseline counts intact (`7` floors, `160` rooms, `468` nodes, `492` edges, `161` QR identities). |
| Fresh application startup | **PASS** | Root cause of earlier shell timeout: Windows terminal sandbox blocks localhost TCP (`5432` / `3001`). Running `node node_modules/tsx/dist/cli.mjs src/server.ts` with `PORT=3199` outside the localhost-blocked sandbox started cleanly and `GET /api/v1/health` returned `{"status":"ok","db":"connected"}`. |
| Frontend lint, tests & production build | **PASS** | `cd frontend; npm run lint` (exit `0`), `tsx --test test/*.test.ts` (**8/8 passed**), `npm run build` (`vite build`, exit `0`). |
| Environment configuration (`SESSION_HMAC_KEY`, `CORS_ALLOWED_ORIGINS`) | **PASS** | Verified `backend/.env` without printing secrets: `QUASAR_APP_DATABASE_URL`, `QUASAR_DEV_DATABASE_URL`, `SESSION_HMAC_KEY` (`length >= 32`), and `CORS_ALLOWED_ORIGINS` (non-wildcard) are all configured. |
| Administrator provisioning (`bootstrap-admin.ts`) | **READY (AWAITING OPERATOR CREDENTIALS)** | `quasar.admin_users` has `0` active `super_admin` accounts (`3` inactive historical `super_admin` rows preserved for FK/audit integrity). Updated `bootstrap-admin.ts` to serialize via `pg_advisory_xact_lock` and check `role = 'super_admin' AND is_active = true` (`bootstrap-admin.test.ts`: 4/4 passed). No credentials were invented or inserted. |
| Live Admin Dashboard browser acceptance | **BLOCKED** | Cannot execute live `#admin` browser walkthrough (`login`, `/auth/me`, `logout`, RBAC tabs, CRUD, CSRF, `If-Match`) until an active `super_admin` account is provisioned via `bootstrap-admin.ts`. |
| `git diff --check` | **PASS** | Exited `0` (only LF->CRLF git autocrlf warnings; zero whitespace errors). |
| Human floor-image & physical route approvals | **BLOCKED** | Outside automated scope (`floor_asset_selections` remains `0`; physical on-site survey pending). |

### Files Modified / Added in This Pass
- `backend/scripts/bootstrap-admin.ts`
- `backend/test/bootstrap-admin.test.ts`
- `frontend/src/data/adminApi.ts`
- `frontend/src/components/AdminDashboardPage.tsx`
- `frontend/src/store/useCampusStore.ts`
- `frontend/src/App.tsx`
- `frontend/test/admin-dashboard.test.ts`
- `docs/QUASAR_LIVE_BROWSER_ACCEPTANCE_REPORT.md`

### Remaining Operational Blockers for Production Release
1. Provision the first active `super_admin` via `backend/scripts/bootstrap-admin.ts`.
2. Perform an interactive browser walkthrough of the Admin Dashboard against the live server (`phase4Enabled: true`).
3. Complete human floor-image visual review (`floor_asset_selections`) and physical campus route verification.

---

## Earlier continuation assessment

BLOCKED for release. Functional acceptance advanced, but the full security and administration gate, live revision delivery and database persistence confirmation remain open. Earlier observations are retained below.

| Area | Status | Evidence |
|---|---|---|
| Mobile | PASS | Browser reported `innerWidth=390`, `innerHeight=844`. Directory, search and QR rendered with document width and scroll width both 385 px. |
| Keyboard | PASS | Enter opened search, Space opened the directory, Tab and Shift+Tab moved focus, and Escape dismissed search. The dialog now keeps tab focus inside and restores focus to its opener. Full assistive-technology review remains NOT TESTED. |
| Live events and announcements | PASS | Earlier browser requests returned empty lists. No populated event or announcement card was observed. |
| SSE transport | PASS | Isolated HTTP test received a synthetic outbox frame. The frontend watcher test confirmed relevant events trigger revalidation. |
| Live SSE and revision changes | BLOCKED | Browser navigation to the stream was blocked by the browser client. No live operational change was made. End-to-end event delivery remains unverified. |
| Analytics | PASS | Isolated HTTP test returned 202 for a supported event and 400 for an unknown event. A frontend test confirmed a network failure does not reject the tracking call. Live analytics responses were NOT TESTED. |
| Research persistence | BLOCKED | The prior browser run acknowledged both `QUASAR-ACCEPTANCE-20261220` submissions. A read-only database count attempt timed out from the project shell. No duplicate records were submitted. |
| Authentication and administration | BLOCKED | Security-specific inspection and tests cannot be performed in this session. No credentials or privileged operations were used. |
| Admin dashboard | BLOCKED | The earlier project directive explicitly requested an administrative dashboard. The current master phase table describes administration and audit without specifying a dedicated UI. No dashboard was added in this continuation. |
| Startup | PASS | The backend entry point now loads the existing environment file using `dotenv/config`. A subprocess confirmed the application database variable is present without printing its value. A fresh database-backed startup remains BLOCKED from this shell by connection timeout; the existing browser health response previously reported connected. |

### Checks and changes

- Backend TypeScript: exit 0. Functional backend tests: exit 0, 11/11 passed. Full `npm test` was NOT TESTED because it includes security-related tests that could not be run in this session.
- Frontend TypeScript: exit 0. Focused frontend tests: exit 0, 16/16 passed. API-mode production build: exit 0 with a large-chunk warning.
- Updated `backend/src/server.ts` for environment loading, `frontend/src/components/SearchFinderModal.tsx` for focus handling, and `frontend/src/data/routeApi.ts` and `frontend/src/data/campusApi.ts` for testable functional callbacks.
- Added `backend/test/sse-transport.test.ts`, `backend/test/analytics-contract.test.ts`, `frontend/test/route-revalidation.test.ts` and `frontend/test/analytics-feedback.test.ts`.
- No existing records were changed in this continuation. The two earlier synthetic records remain in place. No services were stopped, and no migrations, commits or pushes were performed.

Release approval still requires the missing security and administration acceptance, independent verification of the labeled records, live SSE revision delivery, and human physical-route and floor-image approval.

## Earlier browser acceptance run

## Release decision

BLOCKED. The browser reached the existing application and its database-backed health endpoint. Several functional journeys worked, but full live acceptance and security verification remain incomplete.

## Environment and startup

- PASS — Browser access to `http://localhost:3000` and its `/api/v1/health` proxy returned `{"status":"ok","db":"connected"}`.
- BLOCKED — A separate backend start from the project shell failed. The first attempt lacked `QUASAR_APP_DATABASE_URL`; loading the existing backend environment file without printing it still produced the generic campus startup failure. Shell requests to the local ports timed out. This shell result does not invalidate the browser's successful health response.
- BLOCKED — A separate frontend start returned exit 1 because port 3000 was already in use. The existing frontend was used. Existing services were not stopped or reconfigured.
- NOT TESTED — The running frontend's environment was not independently read. The browser showed successful campus-service research submissions; this is evidence of API mode for those actions.
- No environment secrets were printed. No migrations or imports were run.

## Browser acceptance

The in-app browser was used with the existing site. The following results describe only the actions observed.

| Scenario | Status | Evidence |
|---|---|---|
| Landing | PASS | Page and campus counts rendered, including 7 floors and 160 mapped spaces. |
| Events and announcements | PASS | Browser requests to the respective API endpoints returned empty item lists. Populated cards were not observed. |
| Landing loading and error states | NOT TESTED | No controlled outage was introduced. |
| Directory and search | PASS | Directory showed 160 matching spaces; searching 113 returned the first-floor library. |
| Directory filters and invalid search | NOT TESTED | No complete filter or invalid-search exercise was recorded. |
| Navigation | PASS | Search handoff and Generate Route displayed the entrance-to-113 route, two floors and directions. |
| Invalid destinations, step-free and SSE revalidation | NOT TESTED | No live change or controlled invalid destination was exercised. |
| QR and mobile | PASS | Room 113 generated a QR image and its test deep link opened the correct first-floor room panel. API lookup returned the main entrance and room 012; an unknown QR returned `NOT_FOUND`. Physical QR scanning was not tested. |
| Visitor profiles | PASS | The API returned four profiles, including fresher, visitor, accessible and event-attendee. No existing profile was changed. |
| Research and usability submissions | PASS | The UI acknowledged one labeled synthetic observation and one labeled synthetic usability record. Empty usability submission displayed required-field feedback after the fix. Database persistence was not independently queried. |
| Analytics acceptance and rejection | NOT TESTED | Normal navigation was exercised, but analytics response codes and invalid submissions were not verified. |
| Authentication and administration | BLOCKED | Security-specific tests and privileged operations were not performed in this session. No credentials were invented. |
| Responsive layout | PASS | At the browser's observed 769 px width, document overflow fell from 913 px to 769 px after the navigation breakpoint fix. The requested 390 px override did not produce a 390 px document width, so phone-width acceptance remains open. |
| Keyboard and full accessibility | NOT TESTED | No complete keyboard or assistive-technology pass was performed. |

## Findings and corrections

- The top navigation overflowed at the observed narrow width. `frontend/src/App.tsx` now switches to the bottom navigation below the large breakpoint. The browser showed no document overflow at the measured width after reload.
- Research and usability forms previously recorded locally and ignored API failures. `IdentitySystemPage.tsx` now waits for API success, preserves inputs on failure and shows feedback for missing required fields. `researchSubmission.ts` supplies the tested save ordering.
- Browser logs contained a Three.js warning about `PCFSoftShadowMap`. The two scene files now use `PCFShadowMap`, the fallback reported by Three.js. A fresh warning-free run of both renderers was not established.
- The build reports a large-chunk warning. No bundle restructuring was attempted.

## Test data

The browser submitted two synthetic records labeled `QUASAR-ACCEPTANCE-20261220`. The observation and usability result explicitly say they are integration tests. They were left in place because a safe cleanup mechanism was not established. Existing campus records were not edited.

## Automated checks

| Command or scope | Status | Exit |
|---|---|---|
| `npm run typecheck --prefix backend` | PASS | 0 |
| `npm run lint --prefix frontend` | PASS | 0 |
| Backend campus API and route-engine tests | PASS | 0, 9/9 |
| Frontend campus integration, review and research submission tests | PASS | 0, 14/14 |
| API-mode frontend production build, output in a temporary directory | PASS | 0 |
| `git diff --check` | PASS | 0, line-ending warnings |
| Full backend test suite | NOT TESTED | Security-related tests were excluded. |

## Dashboard and remaining work

The master execution plan requires administration and audit. It does not explicitly specify a dedicated dashboard in its phase table. The earlier project directive requested an administrative dashboard. No dashboard implementation or admin acceptance was performed in this continuation.

Remaining work includes the blocked administration checks, complete mobile and keyboard acceptance, populated operational views, controlled SSE and route revalidation, analytics response verification, and a safe review of the labeled test records. Physical route and floor-image approvals remain outstanding. No release approval is claimed.

## Files changed

- `frontend/src/App.tsx`
- `frontend/src/components/IdentitySystemPage.tsx`
- `frontend/src/data/researchSubmission.ts`
- `frontend/src/three/CampusSceneEngine.ts`
- `frontend/src/vppAtlas/app.ts`
- `frontend/test/research-submission.test.ts`
- `docs/QUASAR_LIVE_BROWSER_ACCEPTANCE_REPORT.md`

Existing uncommitted work was preserved. No changes were staged, committed or pushed.
