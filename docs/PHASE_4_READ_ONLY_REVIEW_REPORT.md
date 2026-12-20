# Phase 4 campus review workspace

## Scope

Phase 4 remains in progress. This continuation adds a read-only view of campus source records, reached from Directory → Review source records. It does not provide administrative editing or approval actions.

## Implemented

- Room totals by verification status, filtering by status and floor, text search and pagination.
- Source page and notes, with links to the existing room map view.
- Building and floor references, registration measurements and separate unlocated-space listings.
- API-mode reads use existing endpoints. Loading and failure states are explicit. Offline mode uses the bundled source data when explicitly selected.

## Verification

- Frontend TypeScript check passed.
- Eleven frontend tests passed, including four new review tests covering source totals, filtering, unlocated records and rendered error states.
- API-mode production build passed. Vite reported a chunk-size warning.
- `git diff --check` passed for tracked changes, with line-ending warnings.
- The new page was not independently checked in a browser or against a running database in this continuation.

The earlier live API and browser checks are user-reported. They do not establish live acceptance for this new page.

## Remaining acceptance

Administrative management, authentication, authorization, privileged writes and audit history remain incomplete. Security-related implementation and verification were not performed in this continuation. Phase 4 cannot be accepted yet, so Phase 5 was not started.

Physical route validation and human floor-image approval remain outstanding. No database records, migrations, credentials or running services were changed.
