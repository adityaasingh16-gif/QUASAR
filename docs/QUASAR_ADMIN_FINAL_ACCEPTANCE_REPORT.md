# Admin functional acceptance report

## Decision

Acceptance remains open. The functional corrections below have automated coverage. Live administrative writes, database consistency and permission acceptance were not verified.

## Findings and fixes

| Finding | Evidence and correction |
|---|---|
| Visitor room closures were absent from the display | `/conditions/active` existed but had no visitor UI consumer. Added a shared feed, refresh on updates/focus and polling, expiration handling, and matching room notices in the map, directory, search and navigation. The existing route engine already rejects closed destinations. |
| Local schedule defaults shifted by browser timezone | The forms populated `datetime-local` with UTC text and parsed it as browser-local time. Inputs now explicitly use Asia/Kolkata and validate the time window. |
| Analytics errors appeared as an unavailable summary | Overview discarded the error. Revisions and analytics now load independently and analytics offers retry. |
| Visitor event cards could remain stale or show ended/cancelled events | Feed refreshes on notifications and polling, filters status and end time, and displays the start in campus time. |
| Route fallback watched only graph changes | Periodic checks now compare active condition IDs with the computed route snapshot when available. |

## Verification

- Frontend `npm run lint` (`tsc --noEmit`) passed.
- Focused frontend functional suite passed 23/23, including synthetic closure time boundaries, campus time conversion, event visibility and condition-set comparison.
- Backend TypeScript passed. Focused functional tests passed 11/11, including route benchmark and isolated SSE transport.
- API-mode frontend production build passed with a large-chunk warning.
- `git diff --check` passed with line-ending warnings.
- Browser opened the running visitor directory and showed 160 spaces. The public active-conditions response was empty. The reported F4-417 closure could not be reproduced live.
- No security test suite was run in this pass.

Commands run from `frontend` with exit code 0

```powershell
npm.cmd run lint
.\node_modules\.bin\tsx.cmd --test test/campus-conditions.test.ts test/campus-integration.test.tsx test/campus-review.test.tsx test/campus-updates.test.tsx test/journey-stage-list.test.tsx test/research-submission.test.ts test/route-revalidation.test.ts test/analytics-feedback.test.ts
```

The API-mode build used a new temporary output directory with `--emptyOutDir false`.

Commands run from `backend` with exit code 0

```powershell
.\node_modules\.bin\tsx.cmd --test test/campus-api.test.ts test/route-engine.test.ts test/sse-transport.test.ts test/analytics-contract.test.ts
npm.cmd run typecheck
```

## Files changed in this pass

`frontend/src/data/campusApi.ts`, `campusConditions.tsx`, `campusTime.ts`, `routeApi.ts`, `frontend/src/main.tsx`, `frontend/src/vppAtlas/VppAtlasMap.tsx`, `app.ts`, `frontend/src/components/AdminDashboardPage.tsx`, `DirectoryPage.tsx`, `SearchFinderModal.tsx`, `NavigationPage.tsx`, `CampusUpdates.tsx`, `frontend/test/campus-conditions.test.ts`, and the two admin acceptance documents.

## Remaining work

- Verify a synthetic closure through an isolated database and the full admin-to-visitor flow, including cancellation, expiration, revisions and audit records. No real classroom was modified.
- Verify live announcement/event creation, changes, refresh, multi-tab delivery and reconnect behavior in an isolated environment.
- Independent security, authorization, database privilege and privileged-workflow verification remain blocked in this pass.
- Verify admin list actions, audit pagination and responsive/keyboard behavior in a live acceptance session. Editing workflows beyond the existing create/cancel controls need a separate implementation decision.
- Full security-inclusive test suites and database integration tests were not run. No migrations, commits, pushes or deployments were performed.
