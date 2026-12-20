# Repository readiness audit

The workspace is on `main` at `dc8a6ac`, with existing modified documentation and an untracked backend and reports. Preserve all of them. No Git commits or database initialization are part of this continuation.

The backend contains the campus schema, separate Prisma configuration, importer and validation scripts. The supplied master prompt reports a populated `quasar_dev`, 160 rooms, 468 nodes, 492 edges, 323 via points, 14 assets and two completed import runs, including a successful rollback check. These are user-provided results. Codex has not independently queried the database in this continuation.

The frontend currently uses `StaticRepository` and `ATLAS_CAMPUS` for map and directory data. `NavigationPage` calls the browser route function, and the map can calculate its own route. The existing backend has no HTTP application entry point. The documented read API also references revisions, announcements, event data and canonical image approvals absent from the 15-table Phase 1 schema.

Phase 2 is the next implementation gate. Start with read-only campus, floor and room services and test their responses. Preserve the existing map until a complete backend payload can drive it. Do not fabricate revisions, operational data or approved images. Phase 3 must replace duplicate route calculation with a shared route response. Later phases depend on those gates.

The existing application connection wrapper expects an explicitly supplied development connection. No environment files were opened or changed. Live API acceptance requires a separately configured runtime connection. Tests using a service double establish HTTP behavior only.
