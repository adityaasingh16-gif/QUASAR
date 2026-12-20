# Frontend and database data-flow audit

## Decision

**Running frontend mode is unverified.** The checked-in default is offline. API mode is available when Vite supplies the exact value `api` for `VITE_QUASAR_DATA_SOURCE`. The source contains both paths. A healthy backend cannot establish which path the browser selected.

The tool session could not reach `http://127.0.0.1:3000/src/data/campusApi.ts` within five seconds. This does not establish that the user's frontend is down. The current shell had no selector, and the frontend directory listed only `.env.example` among `.env*` files. The running Vite process can have its own inherited environment. No running process configuration was changed or inspected directly.

## Source selection

- `frontend/src/data/campusApi.ts:3-4` defines `useCampusApi` by exact equality with `api`. Missing or other values select offline mode.
- `frontend/src/vppAtlas/data.ts:2,12,14` imports `frontend/src/vppAtlas/campus.json` as `StaticRepository` and `ATLAS_CAMPUS`. This import remains in the frontend even in API mode. A bundled JSON module alone does not prove it supplied the displayed map.
- `frontend/src/vppAtlas/VppAtlasMap.tsx:17` calls `mountAtlas` with `ApiCampusRepository` in API mode and otherwise passes no repository. `frontend/src/vppAtlas/app.ts:18,26` defaults to `StaticRepository` and calls `repo.load()`.
- `frontend/package.json:7` starts Vite on port 3000. `frontend/vite.config.ts:43` proxies `/api/v1` to `http://127.0.0.1:3001`. Browser requests therefore appear against port 3000, even when the proxy forwards them to the backend.

## Data flow by feature

| Feature | API mode | Offline mode |
|---|---|---|
| Directory | `DirectoryPage` calls `loadDirectory` on load and filter changes. It reads `/floors`, `/rooms/facets` and paginated `/rooms`. | `DirectoryPage` filters `ATLAS_CAMPUS.rooms` locally. |
| Map and floors | `VppAtlasMap` → `mountAtlas` → `ApiCampusRepository.load` reads `/map/bundle`, `/navigation/graph` and each `/floors/:level/geometry`. It assembles rooms, geometry, nodes and edges for the renderer. | `mountAtlas` → `StaticRepository.load` returns bundled campus JSON. |
| Navigation | `NavigationPage.generate` → `calculate` → `loadRoute` → `POST /api/v1/routes/compute`. The returned object is passed as `computedRoute` to `VppAtlasMap`. The atlas reuses it when the selected endpoints and accessibility setting match. | `loadRoute` calls local `findRoute` in `frontend/src/vppAtlas/nav.ts`. |
| Standalone map route | `mountAtlas.runRoute` calls `loadRoute` when no matching computed route was supplied. | The same helper uses local `findRoute`. |
| Landing counts | `LandingPage` → `loadOverview` → `GET /api/v1/campus/overview`. | Counts use `ATLAS_CAMPUS.rooms` and `floors`. |

Paths in the table are relative to `/api/v1`. The shared `read` function in `frontend/src/data/campusApi.ts:9-11` performs the fetch. Its `ApiCampusRepository.load` at lines 46-72 returns API-derived geometry and graph data. API errors propagate; this repository does not silently retry with the static repository. The map's generic mount error can obscure the underlying load failure.

The backend paths are in `backend/src/app.ts:78-94`. `backend/src/services/campus.ts` implements `rooms`, `floorGeometry`, `navigationGraph` and `routeSnapshot) using Prisma queries. `backend/src/db/application.ts` selects the `quasar` schema. Source inspection establishes the intended database path, not that the running process is connected to the expected populated database.

## Other frontend paths

- `frontend/src/components/SearchFinderModal.tsx:33-34,110` searches `ATLAS_CAMPUS` directly, even in API mode. Its Navigate action writes the `atlas-to` hash for `NavigationPage`.
- `frontend/src/components/QrAndMobilePage.tsx:26,72,201` selects, resolves and lists rooms from `ATLAS_CAMPUS`. It does not use the API for that lookup.
- `frontend/src/components/IdentitySystemPage.tsx:82-87,106,121` uses `ATLAS_CAMPUS` for room selection, counts and its directory. Its `openNavigation` sets the legacy store destination, whereas `NavigationPage` reads the `atlas-to` hash and its own state.
- `frontend/src/components/LandingPage.tsx` still uses `FLOORS` and static highlighted facilities for cards and actions. `frontend/src/App.tsx:45-49` and `frontend/src/store/useCampusStore.ts:227-232` use the older `CAMPUS_ROOMS` identifiers for selection. The local source has 90 legacy IDs and 160 atlas IDs, with zero shared IDs. Legacy selection can therefore fail for atlas room IDs.
- `frontend/src/components/RoomDetailDrawer.tsx` calls the store's `generateRoute`, which uses `computeCampusRoute` in `frontend/src/data/wayfinding.ts`. The current `App.tsx` does not mount this drawer. The rendered Navigate page uses `loadRoute` instead.

## Evidence and limits

The bundled `campus.json` contains 160 rooms, 7 floors, 468 nodes and 492 edges. The API-mode repository consumes all floor geometry rooms and the full graph returned by the backend. Offline mode uses the bundled equivalents. No live database count or browser response was independently verified in this audit.

The user's observation of no Fetch/XHR requests is consistent with offline mode, but it is not conclusive if recording began after page load or filters hid requests. In API mode, reload with the Network panel open and look for `/api/v1/map/bundle`, `/navigation/graph` and `/floors/*/geometry`. Open Directory and look for `/rooms`; click Generate Route and look for the route POST. The Vite proxy keeps these requests on the frontend origin.

For a running Vite development page, the browser console can inspect the selector with `(await import('/src/data/campusApi.ts')).useCampusApi`. A true result indicates the API branch for that module. This source-module check does not apply to a production bundle.

## Smallest recommended changes

1. Start the frontend in API mode with `VITE_QUASAR_DATA_SOURCE=api` in the Vite process environment. Restart the frontend if its startup mode changes. Keep the existing backend and database intact.
2. Verify the browser requests above and compare room counts and the route response with the displayed geometry. Record failures explicitly. Do not silently switch to offline data on API failure.
3. Reuse a shared API-backed campus/directory data source for `SearchFinderModal`, `QrAndMobilePage` and `IdentitySystemPage`. Keep offline selection explicit for the drawing mode.
4. Align room selection and deep links around atlas IDs. Replace the legacy store-only navigation handoff with the existing `atlas-to` handoff, and update landing card actions to resolve real room IDs. Preserve the current map renderer and route result contract.

Only this audit was added. No source files, database records, environment variables or running services were modified.
