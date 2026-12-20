# Phase 2 live acceptance

## Decision

**BLOCKED — live acceptance not established.** The application connection was absent from both the current process and the local environment file. The backend startup attempt exited with code 1 and reported that `QUASAR_APP_DATABASE_URL` was required. The existing database was not contacted.

The server reads only `QUASAR_APP_DATABASE_URL` for its application connection. The migration and importer variables remain separate and were not used. No environment file, schema, migration, database record or Git history was changed.

## Live evidence

| Check | Result |
|---|---|
| Runtime PostgreSQL identity and schema | Not verified |
| Live campus, building, floor and room reads | Not run |
| Live search, filtering and pagination | Not run |
| Live floor geometry, graph and asset responses | Not run |
| Live HTTP status codes | None obtained |
| Runtime security verification | Not performed |
| Browser live integration | Blocked |

The known project health endpoint on port 3001 was unavailable. Vite started in API mode on port 5173. Chrome displayed `ERR_CONNECTION_TIMED_OUT` for the local test page. The test tab and Vite process were closed. No browser console, responsive layout or successful network evidence was established.

## Offline evidence

The backend suite passed 18/18 tests. The HTTP and repository tests use an in-memory database double, including the building endpoints. Both TypeScript checks passed in this continuation. Earlier isolated production builds passed with a large-chunk warning.

The new building reads are `GET /api/v1/buildings` and `GET /api/v1/buildings/:id`. The existing map responses expose null underlay URLs while no floor image has been approved. The asset delivery endpoint remains unimplemented. No image was selected or served as canonical.

## Phase ownership

- Phase 2 owns read responses and revision-aware validators. The current schema has no revision store, so revision-aware responses remain incomplete.
- Phase 3 owns the authoritative route calculation and shared map/instruction result. The browser still calculates routes separately.
- Phase 4 owns administration workflows. Phase 5 owns events, temporary conditions, announcements and update delivery. These operational records are absent from the current campus schema.
- Human image approval and physical route validation remain outstanding.

## Next gate

Once the application connection is available through the approved local process, run the actual backend and verify read endpoints against the populated database. Repeat browser checks in a browser that can reach the running frontend. Record real status codes, response results and any console or network failures. Complete the outstanding review before accepting Phase 2. Phase 3 has not started.
