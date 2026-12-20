# QUASAR 5.0 — Independent Backend Architecture Review

**Review scope:** Phase 0 documents and the checked-in frontend data/source only. No backend, database, or migration exists in this checkout. This review did not create a database, install dependencies, modify existing files, or run a test suite. One read-only invocation of the existing `nav.ts` against `campus.json` was used to recalculate the documented route benchmark.

## Decision summary

**Architecture approval: NEEDS CORRECTION.** The modular-monolith direction and preservation intent are reasonable, but key schema, import, route-validity, synchronization, and security details are not yet precise or safe enough to implement from. **Milestone 1 (Database & Import) is not ready to start.** Correct the critical items below and settle the source-to-schema mapping, then review the revised documents before database implementation.

The reviewed route audit is at `docs/ROUTE_GRAPH_AUDIT.md`; it is not at the repository root as the supplied list suggested. The repository contains no `.git` directory, so Git history/status preservation could not be checked.

## 1. Project preservation

| Finding | Result |
|---|---|
| Seven floors, 160 rooms, 468 nodes, 492 edges | **PASS** — independently parsed from `frontend/src/vppAtlas/campus.json`. |
| Status buckets | **PASS** — 103 `cross-checked`, 47 `drawing-only`, 10 `conflict`; totals equal 160. |
| Unlocated spaces | **PASS** — `meta.unlocated` has two records. The migration names Security (020) and House Keeping (024), with areas 18.58 and 15.64 m². |
| Separate floor overlays | **PASS** — all seven `floor-0.jpg` through `floor-6.jpg` files exist. |
| Floor geometry / registration | **PASS** for source presence — all floor records have circulation, walls, notes, underlay and registration; the import plan explicitly retains these and underlay corners. This does not prove an import has occurred. |
| Stable room and node IDs | **NEEDS VERIFICATION** — migration says preserve IDs, but there is no importer to verify round-trip identity or relationship coverage. Schema should explicitly define source IDs as stable keys. |
| Existing geometry / via coordinates | **NEEDS CORRECTION** — plan says retain the fields, but `via_json` and multiple `*_json` fields are underspecified as typed JSON and lack validation/round-trip rules. Test exact coordinates and ordering, including reversed traversal. |
| Preservation through migration | **NEEDS CORRECTION** — exact count assertions are good but insufficient. Add field-level hashes/fixtures and assertions for every source room/node/edge ID, polygons/door points, statuses/notes, floor geometry/registration, edge via arrays, entry/shell/solar, and both unlocated records. No import or rollback was executed. |

## 2. Application coverage and missing consumers

The feature matrix accounts for all 16 current workspaces and six future capabilities. Keeping rollout/pitch presentation material static is appropriate. Several mappings remain incomplete or contradictory:

- **NEEDS CORRECTION — landing and legacy identity:** the audit identifies legacy `campusData.ts`/`App.tsx` references and legacy room IDs, but the API/feature matrix assumes consumers switch to canonical Atlas IDs. Specify a compatibility resolver and migration sequence for query/hash links and legacy IDs. The listed legacy alias mapping is not complete evidence that every current highlight, bookmark, and deep link resolves.
- **NEEDS CORRECTION — map data contract:** `/map/bundle` is described as shell/cores/entry/floor index, while the feature matrix says it supplies `core`; geometry detail endpoints omit a clear contract for `solar`, exterior stair geometry, labels, and all data needed by the current renderer. Define the exact response shapes before integration.
- **NEEDS CORRECTION — events/temporary destinations:** event venues are not integrated into `/rooms` search or directory results; no endpoint is specified to list/search event-specific destinations. No `event_nav_nodes`/`event_nav_edges` or equivalent persistent model exists despite route design promising temporary graph overlays. Specify create/update/cancel, destination resolution, search visibility, QR resolution, routing and event-end deactivation semantics.
- **NEEDS CORRECTION — room/facility availability:** room detail exposes active conditions, but there is no general facility availability model or API contract distinguishing a room closure from a route-blocking edge/core closure. Define availability statuses and their consumers (directory, details, map, routes).
- **NEEDS CORRECTION — announcements:** schema has audience and floor targeting but no event relationship; API filters only audience/floor. Define event targeting and activation boundary/time-zone behavior if required.
- **NEEDS CORRECTION — accessibility:** a boolean edge flag cannot explain why a route is or is not step-free, entrance accessibility, door width/surface/grade, lift availability, or verified status. The contract should define accessible-route guarantees and warning/unknown semantics. Existing checklist remains local and is not covered by an API, which is acceptable only if intentionally device-local.
- **NEEDS CORRECTION — QR:** `target_type` permits `entrance` and `custom`, but columns only reference room/event venue. Require exactly one valid target and define entrance/custom target storage, stable code lifecycle, redirects, revocation, and who can create/deactivate identities.
- **NEEDS CORRECTION — admin coverage:** no APIs exist for managing navigation graph geometry, floors, departments, visitor profiles, signage templates/placements, research retention/deletion, or admin users/roles. Either define protected endpoints/workflows or declare these seed-only/read-only for Milestone 1 and later milestones.
- **NEEDS VERIFICATION — frontend integration:** matrix maps endpoints to current consumers, but none are implemented and no concrete API client/query-key contract is present. Confirm active page components and payload requirements at integration time.

## 3. Database design

### Confirmed sound decisions — PASS

- PostgreSQL with a modular monolith and one transaction boundary is appropriate for this scale; Redis and microservices are not justified by the evidence.
- Separate asset storage, SHA-256 metadata, source provenance, canonical room/node IDs, FK relationships, indexes for common room filters, and isolated time-bounded conditions are good design directions.
- Explicit room verification statuses and retaining drawing/schedule/traced area values address known data ambiguity.

### Required corrections

- **NEEDS CORRECTION — stable import keys:** use source IDs/codes as deterministic unique keys for campuses, buildings, floors, rooms, nodes, cores, assets, aliases, QR destinations and any imported edges. The current `nav_edges.id` has no source value and `(node_a_id,node_b_id,kind)` is order-sensitive for an undirected graph. Define a canonical unordered endpoint key or deterministic edge key; normalize endpoint order on import and reject duplicate/reversed duplicates.
- **NEEDS CORRECTION — schema constraints:** add `CHECK`s/enums and FK/unique rules for valid floor levels, finite coordinates/distances, nonnegative distances, one destination per room node, node floor consistency, valid node/core/room kinds, event time order, and exactly-one QR target. Use composite constraints where needed to ensure a node's `floor_level` agrees with its `floor_id`. Current JSON columns conceal structure and cannot enforce these invariants.
- **NEEDS CORRECTION — target references:** `temporary_conditions.target_type/target_id` is a polymorphic string with no FK, allowing stale or misspelled targets. Use typed nullable FKs with an exactly-one-target constraint or dedicated typed target tables. Apply the same discipline to event route overlays.
- **NEEDS CORRECTION — event graph:** define persistence and referential integrity for temporary event nodes/edges and their owning event; enforce temporal scope, prevent an event route from resolving after its event ends, and avoid mutating permanent navigation rows.
- **NEEDS CORRECTION — revision/audit history:** `data_revisions` has no stated initial row seeding/upsert semantics or concurrent increment rule. Specify atomic `revision = revision + 1` under transaction/row lock and idempotency for retried writes. `audit_logs` is called immutable, but no DB permissions/trigger/retention policy establishes immutability. Define actor, request/correlation ID, before/after redaction, and append-only DB role permissions.
- **NEEDS CORRECTION — transaction concurrency:** updates need optimistic concurrency (`If-Match`/expected entity version) or equivalent to prevent lost admin updates. State transaction isolation and conflict response. The outbox event, audit record, entity update and revision bump must commit atomically; SSE delivery is at-least-once and consumers must deduplicate.
- **NEEDS CORRECTION — migration/rollback:** no rollback plan is specified. Define expand/backfill/verify/switch/rollback steps, backup and restore point, importer dry-run, staging target, and what happens if a rerun encounters changed rows. A destructive “upsert” must not silently overwrite admin-edited fields with source seed values.
- **NEEDS CORRECTION — JSON semantics:** Prisma JSON fields do not by themselves validate source geometry. Define JSON schemas and unit conventions, retain unknown source fields or explicitly map them, and verify lossless import/export. Clarify the room polygon and edge `via` coordinate coordinate reference/axis convention.
- **NEEDS CORRECTION — department integrity:** source room `department` may be raw text disconnected from the proposed departments table. Import raw source text unchanged; map to `department_id` only through an explicit reviewed mapping, preserving unknown values.
- **NEEDS CORRECTION — indexes:** add indexes for event active windows/slug, announcement publication windows and target filters, QR lookup, room aliases (normalized searchable form), condition target and active-window lookup, outbox pending order, audit time/entity/actor, and revision reads. Trigram index needs `pg_trgm` extension and actual query definition; plan extension ownership and test query plans. Avoid indexing every JSON field without query evidence.
- **NEEDS CORRECTION — database roles:** specify separate migration/owner, runtime read/write, and backup roles; runtime should not own schema or bypass audit. Row/table privileges need align with documented admin roles; DB RBAC alone does not replace API authorization.

### Base64 and image deduplication

The seven separate JPEG overlays coexist with embedded data URIs in `campus.json`. **PASS** on identifying duplication and proposing separate assets. **NEEDS CORRECTION** on import details: hash both the decoded embedded bytes and overlay files, compare hashes/size/MIME/dimensions, fail closed on mismatch, and record the chosen canonical source plus checksum. Deduplicate by SHA-256 with a unique constraint and deterministic asset key; preserve source files unchanged. Verify that `underlay.corners` remain attached to floor geometry when URI is removed. Do not assume all identical assets are interchangeable without checking floor identity and image dimensions.

## 4. Migration and idempotency

The plan's upsert sequence and exact row-count gate are a useful outline (**PASS**). Idempotent import is **NEEDS VERIFICATION**, because `backend/prisma/seed.ts` does not exist and no conflict/update behavior is defined. The source-to-model mapping is incomplete for `meta.registration`, entry/shell/solar, external stair (`MS` is named but its exact floor geometry and graph relationship are not), floor images, all room provenance, and alias canonicalization. Run a dry-run against an empty disposable database and a second import against the same database; require identical counts, stable IDs, no duplicate assets/aliases/edges, and unchanged hashes/geometry. Add failure injection mid-transaction and prove rollback. Do not treat matching counts alone as proof of data fidelity.

## 5. Route engine and physical validity

### Route benchmark — PASS (recalculated)

Using the existing `nav.ts` against the checked-in `campus.json`, `F0-012@0` → `F0-001@0` returns **87.01 m**, **29 graph nodes**, **44 expanded nodes**, and **10 direction steps**. The 44 include 15 synthetic bend points; graph nodes are the actual node sequence, graph edges connect adjacent graph nodes, and expanded geometry points represent edge `via` coordinates. The result agrees with the documented benchmark. This verifies only the current code/data output, not physical correctness.

### Route findings

- **NEEDS CORRECTION — distance accounting:** `nav.ts` uses graph edge `m` for route totals, but splits edge distance across `via` segments for direction building. Ensure the backend preserves the same total-distance contract and validates that via geometry is plausible relative to stored edge distance; do not accidentally sum synthetic legs and double-count.
- **NEEDS CORRECTION — physical route validity:** reachability over an abstract graph proves only graph connectivity. It does not prove corridors avoid room interiors, edges cross walls only at doors, the `via` line follows navigable space, open-to-sky areas are traversable, a door is usable, or geometry matches current conditions. The benchmark and reported zero unreachable destinations are not validation of these claims.
- **NEEDS VERIFICATION — drawing checks:** no physical route overlay, polygon intersection, wall/door validation, floor-by-floor visual comparison, or survey evidence was supplied. The 012→001 route must be overlaid on source plans and checked by a person familiar with the building. Check reverse traversal for all via edges and inspect suspicious zero/short edge lengths.
- **NEEDS CORRECTION — vertical transitions:** model floors, core identity, landing nodes, and transitions with explicit consistency constraints. Test all stair/lift connections and route transitions both directions. `msStair` is rendered in `app.ts` but absent from the 492 graph edges; keep it out of routing unless surveyed and connected deliberately.
- **NEEDS CORRECTION — accessibility semantics:** an edge boolean and a request boolean are insufficient to ensure step-free travel. Validate entrances, lifts, ramps and transitions; report unknown/unverified accessibility distinctly. Dynamic lift outages must cause recomputation and a clear no-route/alternative response.
- **NEEDS CORRECTION — authoritative route result:** API proposes one backend route result, but integration design still permits `VppAtlasMap` to fetch independently. Require the caller to pass the exact route response to both `NavigationPage` and renderer. Version the response with navigation, condition, event revisions and route algorithm version; define stale-route behavior and stable expanded geometry format.
- **NEEDS CORRECTION — errors:** contract says `404`/`NO_ROUTE` in tests but does not define route endpoint status/envelope, unknown origin/destination, inactive event, or stale source handling. Specify these cases.

## 6. Synchronization and dynamic conditions

- **PASS** — transactionally writing entity, audit, revision and outbox; domain revisions; targeted frontend invalidation; in-process cache are sound concepts for one deployment.
- **NEEDS CORRECTION** — “post-commit cache invalidation” plus outbox dispatch has a crash gap unless cache invalidation/dispatch is driven from the committed outbox and is idempotent. Specify polling/claiming, retry/backoff, poison-event handling and multi-process behavior.
- **NEEDS CORRECTION** — `?sinceRevision=` is ambiguous across multiple domains. SSE `Last-Event-ID` needs a globally ordered durable cursor and replay query; on reconnect replay all missed events or return an explicit reset requiring full revision fetch. Define heartbeat, proxy buffering/timeouts, connection limits and auth/CORS behavior.
- **NEEDS CORRECTION** — condition expiry every 60 seconds creates up to roughly one-minute stale status and multiple backend instances may execute the worker. Define effective-time filtering at route-read time (so expired conditions never block routes), a DB-safe claim/lock or singleton worker, idempotent status transition and time-zone/clock policy. Route results must use a consistent transaction snapshot of graph, cores, event and conditions.
- **NEEDS CORRECTION** — event end deactivation is not specified as a transition or query-time rule. Ensure event venues are excluded immediately when `ends_at <= now`, independently of a delayed worker; define event revision/outbox behavior.
- **NEEDS VERIFICATION** — selective cache invalidation is described but no dependency map exists for rooms, floor geometry, map bundle, search, conditions, events and routes. Document query keys/dependencies and show unaffected caches stay valid.

## 7. Security review

Security controls are generally named but not sufficiently specified to safely implement (**NEEDS CORRECTION**):

- **Auth/session invalidation:** signed JWT cookies conflict with “revoke session” logout unless a server-side session/denylist/version check exists. Prefer opaque server-side sessions or define token `jti`, rotation, storage, expiration, revocation and key rotation. Define idle/absolute expiry and secure cookie domain/path. Do not treat JWT signing alone as session revocation.
- **CSRF:** choose one explicit approach. Double-submit requires a readable CSRF token and origin checks; SameSite=Lax alone is not a complete contract. Define protection for every cookie-authenticated state-changing method, including uploads and logout.
- **Provisioning/RBAC:** no secure first-admin bootstrap, password reset, MFA policy, account lockout/disable session revocation, role assignment endpoint, or permission matrix is documented. `viewer` permissions conflict: security plan calls it read-only audit view but contract only gives `super_admin` audit access and omits viewer. Resolve role matrix and default-deny policy.
- **CORS/rate limits:** exact-origin allowlist is good, but credentialed CORS settings, allowed headers/methods and production config are absent. Per-IP/per-email login limits need proxy trust configuration, normalization, shared coordination if multiple processes, and generic error responses. Define route-compute and analytics quotas and request size limits.
- **Uploads/assets:** magic bytes do not validate SVG safety; sanitization must use a robust allowlist/sanitizer or disallow SVG. Define image decode/re-encode, dimensions, decompression limits, storage outside executable web root, cache invalidation and authorization. Public asset URL policy and SVG content security need clear handling.
- **Audit/privacy:** avoid storing raw IP/session tags/participant data without retention and access rules; redact secrets and sensitive text from before/after JSON. `analytics_events.meta_json` needs strict allowlisted keys, retention/aggregation and anti-spam limits. Research endpoints need abuse controls and deletion/retention policy.
- **Secrets/backups:** environment variables and daily dumps are a start, but secret manager/rotation, TLS to database, encrypted backups, off-host copies, restore objectives (RPO/RTO), restore drill evidence and least-privilege backup access are missing. Do not label backups recoverable until restore is tested.
- **Operational security:** define TLS, security headers/CSP, dependency update/vulnerability process, structured security logging, log retention, health endpoint information disclosure, and production error behavior. No implementation has been inspected.

## 8. Performance review

**PASS** — in-memory graph caching and a modular monolith are proportionate to 468 nodes/492 edges; no evidence supports Redis or service decomposition. Seven floor images should be served separately with immutable/content-hash URLs, ETag and appropriate cache policy.

**NEEDS CORRECTION** — `/rooms` pagination caps page size but lacks deterministic ordering, cursor strategy for future growth, normalization/trigram search semantics and query-plan targets. Apply pagination to events, audit, observations and analytics too. `/floors/:level/geometry` may return large polygons; define compressed/ETag/version behavior and avoid downloading all floors for initial shell. SSE needs per-connection backpressure, keepalive, limits and graceful shutdown. Route graph reload must be revision-aware and atomic (build new graph then swap); cache keys must include conditions/event where applicable. Measure before adding infrastructure.

## 9. Classification roll-up

| Area | Classification | Summary |
|---|---|---|
| Source inventory and counts | **PASS** | Counts/status buckets and seven overlay files confirmed in source. |
| Preservation intention | **PASS** | Plan names key provenance and geometry fields for retention. |
| Import fidelity/idempotency | **NEEDS VERIFICATION** | No importer or DB exists; second-run and rollback behavior unproven. |
| Schema completeness/integrity | **NEEDS CORRECTION** | Unstable edge key, polymorphic target refs, event graph gaps, constraints and concurrency missing. |
| API/workspace coverage | **NEEDS CORRECTION** | Endpoint/consumer gaps for events, facilities, admin and current legacy IDs. |
| Route benchmark | **PASS** | Recalculated against current code/data with all four benchmark values matching. |
| Physical route quality | **NEEDS VERIFICATION** | No physical plan overlay or field validation; graph connectivity is insufficient. |
| Route authority | **NEEDS CORRECTION** | Require one shared backend response consumed by sidebar and renderer. |
| Dynamic update design | **NEEDS CORRECTION** | Durable replay, multi-instance outbox/expiry and consistent snapshots need definition. |
| Security plan | **NEEDS CORRECTION** | Session revocation, CSRF, bootstrap, role conflicts, upload and recovery controls incomplete. |
| Performance direction | **PASS** | Single-process cache and PostgreSQL suit current scale; no Redis requirement shown. |

## 10. Exact documentation changes required before Milestone 1

1. **`docs/DATABASE_DESIGN.md`** — define deterministic unique source keys, canonical undirected edge identity, relational event route graph, typed condition targets, QR target constraints, geometry JSON schemas/units, department raw-value preservation, revision concurrency, optimistic locking, audit append-only permissions, indexes/extensions, and database roles.
2. **`docs/DATA_MIGRATION_PLAN.md`** — add complete field mapping for all campus/floor/core/room/node/edge data; checksum comparison for embedded and separate images; dry-run and two-run idempotency; exact ID/field/hash assertions; handling of admin-edited rows; transactional failure/rollback and backup/restore procedure.
3. **`docs/API_CONTRACT.md`** — add event destination search/resolve, availability, missing admin workflows or explicitly mark later phase; define endpoint error cases, stable order, cache validators/revisions and route response revision/version fields; resolve viewer role matrix and CSRF/session contract.
4. **`docs/ROUTE_ENGINE_DESIGN.md`** — define via coordinate expansion and distance invariant, vertical transition constraints, accessibility unknown/warning semantics, event graph persistence, physical validation gates, error response, and guarantee that one route object feeds both UI consumers.
5. **`docs/ROUTE_GRAPH_AUDIT.md`** — retain benchmark but label reachability as graph-only; add physical validation status/evidence and note review file location discrepancy (the audit is under `docs/`).
6. **`docs/ROUTE_UPDATE_DESIGN.md`** — define durable globally ordered SSE cursor/replay/reset, outbox dispatcher retry and multi-instance behavior, query-key dependency map, effective-time routing, multi-instance expiry locking, event-end handling and stale route response behavior.
7. **`docs/SECURITY_PLAN.md`** — choose revocable session design, specify CSRF and cookie expiry, secure admin bootstrap/password recovery, consistent RBAC matrix, credentialed CORS, rate limit deployment model, safe SVG/image handling, privacy retention, TLS/key rotation and tested recovery objectives.
8. **`docs/FEATURE_INTEGRATION_MATRIX.md`** — map each endpoint to current active component and required payload; document legacy ID/hash compatibility and APIs/tables for event venues in search/routing, room availability, departments, accessibility, signage and admin operations. Keep rollout/pitch content static absent editing requirements.
9. **`docs/TESTING_PLAN.md`** — add empty + repeat import comparisons, all-ID/relationship/provenance/geometry/image checksums, rollback/failure-injection, concurrent admin writes, outbox replay/duplicate delivery, expired event/condition behavior, route-via reverse checks, physical plan review and API cache/SSE reconnect tests. Distinguish automated graph assertions from human physical validation.
10. **`docs/BACKEND_AUDIT.md` / `docs/BACKEND_ARCHITECTURE.md`** — update the status from proposed design to blocked pending listed corrections; identify no backend implementation exists and preserve the dual-data/legacy compatibility risk as an integration gate.

## 11. Final Milestone 1 readiness

**NOT READY — corrections are required first.** The source inventory and benchmark are internally consistent, and the migration plan has a sound preservation goal. However, there is no executable schema/importer to establish idempotency, the proposed relational model cannot safely represent all promised dynamic route destinations and conditions, and rollback/concurrency/security contracts are incomplete. Resolve the documentation changes above before creating the database or starting Milestone 1. This is a design-readiness decision, not a claim that source data is corrupt or that a migration has failed.
