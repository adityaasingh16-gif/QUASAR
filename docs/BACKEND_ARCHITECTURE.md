# QUASAR 5.0 — Backend Architecture (Phase 0.3 Corrected)

> **Status:** Architecture specification only. No backend runtime, database, or migration is implemented by this document. Phase 1 is the database and import phase.

## 1. Architecture and technology

Use a TypeScript modular monolith with Node.js, Express, Prisma ORM 7.10.1 (exact CLI/client/adapter pins), and PostgreSQL 16 with `pg_trgm`. Prisma handles ordinary queries and transactions; reviewed raw SQL migrations and queries own PostgreSQL-specific checks, indexes, deferred constraints, grants, and the outbox allocator. Keep route graph snapshots in process with atomic replacement. PostgreSQL LISTEN/NOTIFY plus durable outbox polling provides updates; Redis and separate services are not required by current workload evidence.

## 2. Modules

Modules cover campus/buildings/floors, rooms/facilities, map geometry/assets, directory/search, route engine/accessibility, QR/mobile, events, typed temporary conditions, announcements, visitor journeys/orientation, identity/signage, research/testing, admin authentication/RBAC, audit, analytics, revisions and synchronization. Static presentation content remains frontend-owned unless a concrete operational editing or query need is identified.

## 3. Transactional domain-write contract

For every public-state mutation, validate and authorize first, then use one database transaction for domain changes, optimistic version comparison, audit append, affected revision increments, and outbox rows. Call the restricted `append_outbox_batch(events_json)` function after domain/audit/revision work; it locks and transactionally advances the singleton counter and inserts the explicit contiguous event IDs. The lock remains through outer commit/rollback. Then issue `pg_notify` as a wake-up hint and commit. Roll back the entire transaction on conflict or failure. No direct sequence allocation or outbox insert path is allowed. All runtime writes pass approved stored mutation procedures; application table DML is revoked so a helper cannot be bypassed. The shared helper is internal to those procedures, not a substitute for the database permission boundary.

## 4. Multi-instance synchronization and cache

Each process has its own OutboxTailer and local graph/cache, never a competing shared dispatcher. Each instance commits `LISTEN` registration before loading an initial cache and outbox high-water mark from one consistent snapshot; then it drains durable rows after that cursor. Notifications wake the tailer, and a one-second fallback poll handles missed notifications and listener reconnects. On restart, rebuild the cache from PostgreSQL and drain the durable outbox. Each instance fans events to its connected SSE clients. Replay honors `Last-Event-ID`, deduplicates event IDs, and requests a client snapshot reset if retention has passed the cursor. The durable outbox is authoritative; notifications are not.

Invalidate only query/cache domains dependent on the changed entity. Route results carry navigation, conditions, and events revisions from the same snapshot and are recomputed when any relevant revision changes. See the dependency table and lifecycle rules in `ROUTE_UPDATE_DESIGN.md`.

## 5. Route authority

`POST /api/v1/routes/compute` is the only route calculation authority. Its one versioned response, including ordered floor-aware geometry, steps, warnings, applied conditions, and revisions, is consumed unchanged by `NavigationPage` and `VppAtlasMap`. The 87.01 m, 29 graph-node, 44 expanded-point, 10-step benchmark is a regression contract, not proof of physical accuracy. Human drawing and onsite validation remain separate evidence gates.

## 6. Runtime and security boundaries

Session token storage, rotation, CSRF, CORS, RBAC, upload validation, backups and retention are specified in `SECURITY_PLAN.md`. Database roles and append-only runtime audit privileges are specified in `DATABASE_DESIGN.md`. Phase 1 must implement and test these controls; this architecture does not claim them as implemented.

## Phase 0.4 enforcement addendum

The Phase 0.3 statement that a shared TypeScript transaction helper plus broad application DML “prevents bypass” is withdrawn. The service database role receives read-only table access and `EXECUTE` only on named database mutation procedures. Each procedure runs the domain change, optimistic version check, audit append, revision increment, and restricted outbox append in the caller's single transaction. Procedures share a common audit/revision/outbox helper; the API contract must map every mutating endpoint to an operation procedure before implementation. Direct writes to those tables by the application principal are denied. Import uses a separately controlled bootstrap principal before API service startup. No runtime implementation exists yet.

The append function is owned by a dedicated NOLOGIN outbox role with only counter/outbox/revision privileges; PUBLIC and the app role cannot execute it. Mutation procedures are owned by a separate NOLOGIN least-privilege owner. `SECURITY DEFINER` routines use a fixed trusted search path, fully qualified protected objects, no dynamic SQL, no caller-writable trusted schemas, and explicit revoke/grant statements. Application `SELECT` grants are issued after all schema tables exist, default privileges are revoked, and `admin_users` is restricted to column-level non-credential `SELECT` (`id, role, is_active`). The outbox row lock serializes event writes only; this is proportionate to low-rate administrative updates and should be reconsidered only with measured contention.

Prisma toolchain target is pinned documentation-only to Prisma CLI/client/adapter `7.10.1` and `pg@8.23.1`, on Node 24 LTS with PostgreSQL 16. Raw SQL remains authoritative for grants, custom functions, expression indexes, generated expressions, deferred triggers/constraints and outbox procedures. No packages or manifests were changed. The disposable SQL contract is not executed here because PostgreSQL 16/psql/Docker are unavailable; Phase 1 remains gated on execution and role-level tests.
