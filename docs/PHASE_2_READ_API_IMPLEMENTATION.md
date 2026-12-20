# Phase 2 read API and directory integration

## Status

**IN PROGRESS**. The read service and HTTP routes are implemented against the Phase 1 Prisma schema. The directory and atlas renderer can use the API. Live database acceptance remains pending because no `QUASAR_APP_DATABASE_URL` was configured in the process or local environment file during this continuation. No database connection or migration was executed.

## Available reads

Under `/api/v1`, the server provides `GET /health`, `/campus/overview`, `/map/bundle`, `/floors`, `/floors/:level/geometry`, `/rooms`, `/rooms/facets`, `/rooms/:id`, `/unlocated-spaces` and `/navigation/graph`. Room search accepts `q`, `floor`, `category`, `wing`, `status`, `page` and `limit`. Pages have deterministic ID ordering and a maximum limit of 100.

The graph response preserves source endpoint and via-point order. The map repository reconstructs the existing renderer's campus shape from the bundle, floor geometry and graph responses. Floor image URLs remain null until an approval mechanism exists. The drawing comparison control is unavailable in API mode while no approved image exists.

The current schema has no operational events, announcements, availability, revision or canonical-approval tables. The overview represents unavailable data as null. Event and availability search requests return 501. Revision validators, dynamic updates, asset delivery, QR and remaining documented endpoints are outstanding. No revision values or operational records are synthesized.

## Running the implemented portion

Supply the approved application connection as `QUASAR_APP_DATABASE_URL` in the backend process environment. The existing migration and importer variables remain separate. The server defaults to port 3001.

```powershell
npm --prefix backend start
```

For the frontend development server, set `VITE_QUASAR_DATA_SOURCE=api` in its process environment before starting Vite. The development proxy forwards `/api/v1` to port 3001. Without that setting the existing static experience remains available. Production same-origin routing requires deployment configuration. API failures are shown to the user without substituting static data in API mode.

## Evidence and limits

Offline tests exercise HTTP responses, service query construction, source-to-response mapping and reconstruction of the renderer data through HTTP using an in-memory database double. They do not prove Prisma queries against PostgreSQL. Backend and frontend TypeScript checks passed. An isolated production build passed with a large-chunk warning. Live API tests, browser interaction checks and revision-aware behavior remain pending.

The navigation page and map still compute routes separately in the browser. Phase 3 must replace this with one authoritative backend route result. Physical route accuracy and human image approval remain outstanding.
