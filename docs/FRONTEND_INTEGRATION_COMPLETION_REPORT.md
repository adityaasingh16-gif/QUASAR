# Frontend data integration completion report

## Status

**IMPLEMENTED_NOT_VERIFIED** for live acceptance. The frontend changes passed the focused automated checks below. The user previously reported successful live routing. The newly changed screens were not verified in a live browser during this continuation. Phase 4 has not started.

## Data flow

- `frontend/src/data/campusCatalog.tsx` provides a shared catalog. In API mode it loads the paginated directory, floors, graph counts and core descriptions through the existing API helpers. A failed request leaves the catalog unavailable and offers retry.
- `SearchFinderModal` searches the loaded catalog and uses canonical IDs for map, floor and navigation handoffs.
- `QrAndMobilePage` selects and resolves rooms from the catalog. Generated links contain the encoded canonical room ID and open the map at that room.
- `IdentitySystemPage` uses the catalog for room selection, directory, floor and core references, and counts. Navigation uses the existing `atlas-to` handoff.
- `LandingPage` resolves specific highlight actions to traced room IDs. The general applied-arts card has no single matched room and opens the directory.
- `App` resolves incoming room and route links after catalog loading. `NavigationPage` resolves the destination and uses the existing route helper. API route errors propagate without local calculation.
- The existing directory, atlas renderer and route engine remain in place. API mode is selected by `VITE_QUASAR_DATA_SOURCE=api` at Vite startup. Offline mode uses the bundled atlas explicitly.

## Legacy identifiers

The legacy catalog has 90 IDs and the atlas has 160, with no identical IDs. Comparing normalized room number and floor identified 64 unique matches. The first-aid link has an explicit match to `F0-018`. The remaining 25 legacy IDs are unresolved. They are not mapped by guessing. These aliases support old links and do not create database records or establish surveyed equivalence.

Static content remains in branding, editorial landing cards, quick-search suggestions and the offline atlas. The legacy catalog is retained for resolving old links and older components. Unmatched legacy links show a message directing the user to the directory.

## Executed checks

- `npm run lint --prefix frontend` passed.
- `frontend/node_modules/.bin/tsx.cmd --tsconfig frontend/tsconfig.json --test frontend/test/campus-integration.test.tsx` passed 7/7 tests.
- Tests cover catalog search, IDs and floor names, QR decoding and links, legacy references, rendered search/QR/identity content and error states, API catalog failure, API route requests and errors, and the offline 87.01 m route.
- The API-mode frontend production build passed using a new temporary output directory. Vite reported a large-chunk warning.
- The legacy mapping count was calculated against the bundled source.

The component rendering tests use server rendering and mocked API responses. They do not establish live browser interaction or database connectivity. Both local overview requests were unavailable from this tool session.

## Remaining acceptance

With the existing frontend running in API mode, verify search results, room selection and details, QR generation and reopening, identity directory and signage actions, and direct `room` and `atlas-to` links. Confirm the route POST and geometry requests in the browser Network panel. Check the unavailable-data message in an appropriate test environment without changing the populated database.

Phase 4 readiness remains pending this live acceptance. No database records, migrations, running services or Git history were changed.
