# QUASAR 5.0 — Testing & Quality Assurance Plan (Phase 0.3 Corrected)

## 1. Test Pyramid & Automated vs. Human Validation

- **Automated Backend Unit & Integration Tests**: `vitest` + `supertest` against an ephemeral test PostgreSQL database.
- **Automated Frontend Build & Typecheck**: `tsc --noEmit` (`npm run lint`) and `vite build` (`npm run build`).
- **Human Physical Validation (Separate Gate)**: Automated graph tests prove **abstract connectivity and data fidelity only**. Physical route validity requires human floor-plan overlay review and onsite checks.

---

## 2. Mandatory Test Suites

### 2.1 Data Migration, Field-Level Preservation & Rollback Tests
- **Empty DB + Repeat-Import Idempotency**:
  1. `seed --dry-run` on empty DB asserts zero writes.
  2. `seed` on empty DB asserts exact counts (`7` floors, `160` rooms, `2` unlocated, `468` nodes, `492` edges, `10` conflicts, `47` drawing-only, `103` cross-checked).
  3. **Field-Level Fidelity**: Verify every room ID, polygon, door coordinate, `department_raw`, `note`, `source_page`, `entry`, `shell`, `solar`, `floors.registration_*`, all `468` node coordinates/kinds/cores, all `492` edge distances/accessibility/canonical IDs, and all `170` `via` arrays match source JSON hashes.
  4. **Image Manifest**: Verify both `embedded_registered` and `overlay_sheet` SHA-256s, dimensions, and aspect ratios are archived in `media_assets` + `floor_asset_variants` without modifying source files. Assert no canonical variant or served underlay exists before explicit human visual approval; reject cross-floor, unapproved, and multiple-canonical selections.
  5. **Repeat Import & Admin Guard**: Re-run `seed` on populated DB; assert identical counts, zero duplicate rows, and that `edited_by_admin = true` rows are preserved (logging `SOURCE_CONFLICT_NEEDS_REVIEW` on source diff).
- **Failure Injection & Rollback**: Inject constraint error mid-seed → assert full `Serializable` rollback (0 partial rows) and verify `pg_restore` from `pg_dump`.

### 2.2 Route Engine, Reverse-Traversal & Event-Graph Tests (`G_route_engine`)
- **Known Benchmark**: `F0-012@0 → F0-001@0` returns `metres === 87.01` (`±0.01`), `29` graph nodes, `44` expanded nodes, `10` steps.
- **Reverse-Traversal & `via` Tests**: Test all `170` `via` edges in both directions (`A → B` and `B → A`); assert `via` bend order reverses cleanly and `metres` is identical. Validate endpoint-inclusive `via` length vs `distance_m`.
- **Vertical & Same-Floor DB Constraints**: Assert DB rejects same-floor `stair`/`lift` edges, cross-floor `corridor`/`door` edges, mismatched `core_kind`, and cross-event `event_nav_edges`.
- **Accessibility & Lifecycle**: Assert `accessible: true` excludes `stair` and `g7@0 ↔ ent@0`, reports specific `traced_unverified` warnings, and returns `422 UNPROCESSABLE_ROUTE` when `L1`/`L2` are closed. Assert `scheduled` conditions do not block before `effective_start` and `expired` conditions/events stop immediately at `effective_end` / `ends_at`.

### 2.3 Transactional Outbox, Multi-Instance SSE & Concurrency Tests
- Run all writes as the actual application database principal through the approved mutation procedure. Never insert directly into `outbox_events` or update `outbox_state` in application-role tests.
- **Serialized Counter Allocation**: in session A invoke a real domain mutation that appends event ID 101 and pause before commit. In session B invoke another approved mutation and assert it blocks until A commits or rolls back. After commit, B gets 102; after rollback, B may reuse 101. Verify domain, revision, audit, counter and outbox effects together. Test multiple event batch contiguous IDs and gap-free replay.
- **Denials**: as the app role assert direct domain/revision/audit/outbox/counter writes and direct call to append function fail; PUBLIC cannot execute privileged functions; function owners are NOLOGIN; object shadowing in an untrusted schema cannot change the qualified function targets.
- **Multi-Instance SSE & Replay**: run two app instances with independent tailers against one PostgreSQL database; test listener startup race, notification loss, restart/cache rebuild, Last-Event-ID replay, duplicate suppression, retention reset, slow clients and fallback polling.
- **Optimistic Locking (`If-Match`)**: concurrent same-version mutations return one success and one `409 VERSION_CONFLICT`, with the failed transaction leaving no domain/revision/audit/outbox effects.
### 2.4 Security, Hashed Sessions, CSRF & RBAC Tests
- **Hashed Session Storage**: Assert `admin_sessions.token_hash` equals `HMAC-SHA256(key[token_key_id], rawCookie)` and `rawCookie` never appears in DB rows or logs. Verify current/previous key lookup, old-key session rotation, `POST /auth/logout` revocation (`401` on reuse), and `idle_expires_at` / `expires_at` enforcement.
- **CSRF & RBAC Matrix**: Verify missing `X-CSRF-Token` or mismatched `Origin` returns `403` on all state-changing endpoints (including `/auth/logout` and `/admin/assets`); verify every role (`super_admin`, `campus_editor`, `event_manager`, `facilities_ops`, `viewer`) against all 10 capabilities in the authoritative RBAC matrix.
- **DB Constraints & Privacy**: Assert DB rejects mismatched `qr_identities.target_type`, unsafe `custom_path`, incompatible `temporary_conditions` targets, and `UPDATE`/`DELETE` on `audit_logs` under `quasar_app`.
- **Schema Compatibility**: Apply and introspect raw SQL migrations against PostgreSQL 16 and the pinned Prisma 7.10.1 CLI/client/adapter. Verify the float finiteness helper, JSONB checks, generated columns/expression indexes, deferred constraints, grants, and rollback behavior. This is a planned test; no migration has been run in Phase 0.3.
- **Session Key Rotation**: Verify lookup by `token_key_id` using current and previous HMAC keys, issuance with current key, old-key session rotation/re-HMAC, expiry, logout/revocation, and absence of raw tokens from database and logs.
- **Geometry and Event Integrity**: Negative tests for mismatched room/node floors, vertical endpoints assigned to different cores, invalid vertical same-floor/floor-delta edges, cross-event endpoints, mismatched event venue/node reciprocity, wrong-floor attachment, and reversed duplicate event edges.

## Phase 0.4 mandatory authorization and database-boundary tests

Replace any direct `INSERT`/`UPDATE` of `outbox_events` or `outbox_state` in tests with the real approved domain mutation procedure and its `append_outbox_batch` path. Under the actual app role test: successful domain+revision+audit+outbox commit; forced error rollback of all four; two concurrent writers and counter continuity; multi-event contiguous batches; denied direct app outbox/counter/domain/revision/audit DML; denied direct app execution of append; `PUBLIC` denied function execution; function owners are NOLOGIN; untrusted schema/object shadowing does not alter qualified references; and failed function calls roll back all writes. Use two independent DB connections for the lock test.

Add event authorization negatives for assigned owner, unassigned manager, another event's nested resource, inactive assignment, owner reassignment and super-admin override. Add condition target mismatches for lift/stair/ramp and boundary tests for scheduled/active/expired/cancelled states. Exercise concurrent lifecycle workers and idempotent revision/outbox generation. Keep SQL tests marked NOT RUN until applied to isolated PostgreSQL 16; no tests were executed as part of this documentation correction.

Prisma acceptance pins CLI/client/adapter `7.10.1`, `pg@8.23.1`, applies raw migrations on PostgreSQL 16 and checks introspection drift. Prisma does not own the custom functions, grants, deferred triggers, expression indexes, or advanced constraints.

## Phase 0.4.1 SQL regression tests (planned for PostgreSQL 16 execution)

- **C-01 (`rooms` UNIQUE)**: Verify `rooms` DDL compiles cleanly on PostgreSQL 16 with `UNIQUE(id, building_id, floor_id, floor_level)` and no `core_id`/`core_kind` columns.
- **C-02 (Post-DDL Grants & Column Security)**: Under `quasar_q04_app`, verify `SELECT` succeeds on `admin_sessions`, `media_assets`, `floor_asset_variants`, `floor_asset_reviews`, `floor_asset_selections`, and `admin_users(id, role, is_active)`, while `SELECT` on any credential column (e.g., `password_hash` in production) and all direct `INSERT`/`UPDATE`/`DELETE` fail with `insufficient_privilege`.
- **C-03 (Vertical Core Compatibility)**: Verify `nav_edges` accepts `kind='lift'` with `core_kind='lift'` and `kind='stair'` with `core_kind IN ('stair','external_stair')`, and rejects `kind='lift'` with `stair` or `kind='stair'` with `lift`.
- **C-04 (Reverse-Side Graph Integrity)**:
  - Valid node + vertical edge creation commits cleanly.
  - Updating a referenced `nav_nodes` row (`core_id`, `kind`, `building_id`, or `floor_id`) alone without updating its `nav_edges` fails at `COMMIT` via `vertical_node_edge_core_guard`.
  - Updating both `nav_nodes` and `nav_edges` together in one transaction commits cleanly (`DEFERRABLE INITIALLY DEFERRED`), and `ROLLBACK` restores both.
  - Deleting a `nav_nodes` row referenced by `nav_edges` fails immediately via `ON DELETE RESTRICT`.

## Phase 0.4.2 map-domain outbox regression tests (planned; PostgreSQL 16 required)

`map` is an allowed revision domain and the approved map mutation procedure must use `data_revisions.domain='map'`. Exercise the real Phase 1 map mutation procedure (the procedure that updates a floor/map record, advances its optimistic version, and calls the common audit/revision/outbox path). This Phase 0.4 contract does not define a complete map mutation procedure; do not create a test-only substitute or call protected outbox table DML directly.

1. **Accepted map event:** As `quasar_q04_app`, call the real approved map mutation procedure with a valid map update. Assert the mutation succeeds and exactly one corresponding outbox event is produced with `domain='map'`, the same `revision` returned/current in `data_revisions` for `map`, the expected entity type/ID/action, and an object `payload` matching the documented event shape.
2. **Revision association:** Assert the map revision increments once in that mutation and the event references that exact revision; unrelated domain revisions remain unchanged.
3. **Atomic rollback:** In a transaction, call that same real map procedure and then roll back. Assert the map row/version, `data_revisions('map')`, audit record, outbox row, and counter value all return to their pre-transaction values. No outbox insert is performed by the test itself.
4. **Unsupported domain rejection:** In the isolated validation harness, `SET ROLE quasar_q04_mutation_owner` and call `append_outbox_batch` with one otherwise well-formed event whose domain is an unsupported string (for example `not_a_domain`). Assert the call raises and neither counter nor outbox changes. The application role remains unable to execute this internal function directly.
5. **Existing domains:** Run the existing approved mutation tests for every supported revision domain (`campus`, `directory`, `map`, `navigation`, `conditions`, `events`, `announcements`, `identity`) and assert the emitted event domain/revision pair matches the updated domain's revision. Do not use direct app-role `outbox_events` inserts.
