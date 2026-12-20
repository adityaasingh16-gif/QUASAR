# QUASAR 5.0 — Independent Phase 0.4 Architecture & SQL Review

## 1. Executive Verdict

**Verdict: NOT APPROVED**  
**Phase 1 Readiness Decision: NOT READY**

While Codex's Phase 0.4 corrections substantially strengthen the outbox security boundary, Prisma 7 toolchain specification, event-manager ownership model, lifecycle timing, and floor-image approval schema, **two critical SQL contract defects** were found in `docs/sql/phase_0_4_schema_contract.sql` (including an invalid `UNIQUE` constraint on `rooms` that will fail PostgreSQL 16 compilation immediately, and a `GRANT SELECT` ordering bug that leaves `admin_sessions` and `floor_asset_*` tables unreadable by `quasar_q04_app`). Furthermore, as acknowledged in `PHASE_0_4_CORRECTION_REPORT.md`, PostgreSQL 16, `psql`, and Docker were unavailable, so **zero SQL statements or role-level tests have been executed**.

---

## 2. Review Methodology & Files Inspected

This was an independent static documentation, SQL DDL, and Git state review. No PostgreSQL server was started, no SQL was executed, no packages were installed, and no project files other than this review report were created or modified.

**Files Inspected:**
- `docs/PHASE_0_4_CORRECTION_REPORT.md`
- `docs/ANTIGRAVITY_PHASE_0_3_REVIEW.md`
- `docs/CODEX_PHASE_0_1_REVIEW.md`
- `docs/sql/phase_0_4_schema_contract.sql` (all 407 lines)
- `docs/DATABASE_DESIGN.md`
- `docs/BACKEND_ARCHITECTURE.md`
- `docs/API_CONTRACT.md`
- `docs/SECURITY_PLAN.md`
- `docs/TESTING_PLAN.md`
- `docs/ROUTE_UPDATE_DESIGN.md`
- `INTEGRATION_PLAN.md`
- Git baseline & working tree via `git rev-parse`, `git log -n 3`, `git status --short`, `git diff --stat dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47`

---

## 3. Finding-by-Finding Assessment (C-01 through C-04)

### C-01 — Database-Enforced Mutation & Outbox Security
- **Assessment:** **Partially Corrected / Needs SQL & Coverage Fixes** (**Important** residual gap in SQL specimen; **Critical** runtime execution missing)
- **Verified Strengths:**
  - Dedicated `NOLOGIN` roles (`quasar_q04_owner`, `quasar_q04_outbox_owner`, `quasar_q04_mutation_owner`, `quasar_q04_app`) are declared (`docs/sql/phase_0_4_schema_contract.sql:6-10`).
  - `append_outbox_batch(jsonb)` (`:177-203`), `record_mutation(...)` (`:205-218`), `set_room_availability(...)` (`:226-239`), and `assert_event_manager(...)` (`:302-319`) use `SECURITY DEFINER`, fixed `SET search_path=pg_catalog,quasar_q04,pg_temp`, schema-qualified tables, `REVOKE ALL ... FROM PUBLIC`, and explicit `GRANT EXECUTE`.
  - Temporary `CREATE` grants on `quasar_q04` for owner roles are closed at `:322`.
  - `append_outbox_batch` validates batch bounds (`1..100`), allowlisted domains, and `data_revisions` match, locks `outbox_state` (`FOR UPDATE`), checks `bigint` overflow, inserts contiguous explicit IDs, and calls `pg_notify('quasar_outbox','wake')` (`:183-199`).
  - `TESTING_PLAN.md` §2.3 (`:28-33`) and Phase 0.4 addendum (`:44`) now invoke `set_room_availability` under `quasar_q04_app` instead of direct outbox inserts.
- **Residual Findings:**
  1. **[Critical — `docs/sql/phase_0_4_schema_contract.sql:242-243` vs `:326-356`]**: `GRANT SELECT ON ALL TABLES IN SCHEMA quasar_q04 TO quasar_q04_app` runs at line 242 **before** `admin_sessions`, `media_assets`, `floor_asset_variants`, `floor_asset_reviews`, and `floor_asset_selections` are created at lines 326–356. `quasar_q04_app` receives no `SELECT` on those 5 tables, and no procedure exists yet for session writes or floor-asset reviews.
  2. **[Important — `docs/sql/phase_0_4_schema_contract.sql:242` & `DATABASE_DESIGN.md:108`]**: Granting `SELECT ON ALL TABLES` to `quasar_q04_app` exposes `admin_users` (which in production contains `password_hash`) to general app reads unless column-level `SELECT` or a projection view is used.
  3. **[Important — `PHASE_0_4_CORRECTION_REPORT.md:27`]**: Only `set_room_availability` is written; all remaining mutating endpoints (rooms metadata, conditions, events, QR, announcements, sessions) still require named `SECURITY DEFINER` procedures before their phases begin.
- **Corrective Action:** Move `GRANT SELECT` / `REVOKE` after all `CREATE TABLE` statements, restrict `admin_users` credential columns from `quasar_q04_app`, and complete the procedure inventory per phase.

### C-02 — Prisma 7 Toolchain
- **Assessment:** **Corrected (Documentation)** — **Pass** at specification level; runtime install/introspection pending Phase 1.
- **Evidence:** `DATABASE_DESIGN.md:118`, `BACKEND_ARCHITECTURE.md:7,37`, `TESTING_PLAN.md:38,48`, and `PHASE_0_4_CORRECTION_REPORT.md:33-35` consistently pin `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, and `pg@8.23.1` on Node 24 LTS (`v24.22.0` observed) + PostgreSQL 16, using `prisma.config.ts` and driver adapter while keeping triggers, functions, expression indexes, and grants in raw SQL migrations. No manifest was modified.
- **Corrective Action:** Verify npm registry resolution and run `prisma db pull` drift check against PostgreSQL 16 during Phase 1.

### C-03 — PostgreSQL 16 SQL Correctness (Static Review Only)
- **Assessment:** **NOT APPROVED — Critical SQL Compilation Defect Found**
- **Static Review Findings (NOT runtime-verified; PostgreSQL 16 unavailable):**
  1. **[Critical — `docs/sql/phase_0_4_schema_contract.sql:35`]**:
     `rooms` declares `UNIQUE(id,building_id,floor_id,floor_level,core_id,core_kind)`, but `rooms` (`:30-35`) **has no `core_id` or `core_kind` columns** (likely copy-pasted from `nav_nodes:56`). PostgreSQL 16 will abort with `ERROR: column "core_id" named in key does not exist`.
  2. **[Critical — `docs/sql/phase_0_4_schema_contract.sql:242-243, 326-356`]**: Grant-order defect noted in C-01 leaves `admin_sessions` and `floor_asset_*` tables ungranted to `quasar_q04_app`.
  3. **[Important — `docs/sql/phase_0_4_schema_contract.sql:64, 391` vs `:50`]**: `nav_nodes` permits `kind='stair'` with `core_kind IN ('stair','external_stair')` (`:50`), whereas `nav_edges` (`:64`) and `check_vertical_edge_core()` (`:391`) require `core_kind = kind`. If `external_stair` (`MS`) is ever made routable, `nav_edges` will reject `kind='stair'` with `core_kind='external_stair'`.
  4. **[Important — `docs/sql/phase_0_4_schema_contract.sql:65-66, 398`]**: `vertical_edge_core_guard` fires only on `nav_edges` `INSERT OR UPDATE`. Because `nav_edges` FKs (`:65-66`) reference `nav_nodes(id,building_id,floor_a,level_a)` without `core_id, core_kind`, an update to `nav_nodes.core_id` or `nav_nodes.kind` by a privileged role would not re-trigger `vertical_edge_core_guard`.
  5. **[Verified Sound (Static)]**: `quasar_is_finite_float8` (`:16-18`), `qr_identities` generated `entrance_kind='entrance'` + `MATCH SIMPLE` (`:145-151`), `event_nav_edges` generated `a_key`/`b_key` + `event_edges_undirected_uq` (`:108-122`), `check_event_venue_node_pairs()` deferred constraint trigger (`:272-297`), `temporary_conditions` typed FKs + `num_nonnulls` (`:124-140`), `vertical_core_landings` composite FKs (`:39-56`), and `floor_asset_reviews`/`selections` (`:337-407`).
- **Corrective Action:** Remove `core_id, core_kind` from `rooms` line 35, fix grant ordering after line 356, align `external_stair` edge-core check, and execute the entire script on PostgreSQL 16 with `ON_ERROR_STOP=1`.

### C-04 — Event Ownership & Authorization
- **Assessment:** **Corrected at Design Level** (pending stored-procedure implementation in Phase 5).
- **Evidence:** `events.created_by`, `events.owner_admin_id`, and `event_manager_assignments` (`active`, `revoked_at` check) at `phase_0_4_schema_contract.sql:71-81`; `assert_event_manager(p_actor, p_event)` (`:302-319`) enforces active user, `super_admin` override, `owner_admin_id`, or active assignment, returning `P0002` (`404`) on unassigned/cross-event access. `API_CONTRACT.md:66`, `SECURITY_PLAN.md:25-31,45`, and `DATABASE_DESIGN.md:122` consistently require session-derived actor identity and stored-row event resolution.

---

## 4. Assessment of I-01 through I-04

- **I-01 (Lifecycle & SSE):** **Corrected at Design Level** (`DATABASE_DESIGN.md:124`, `ROUTE_UPDATE_DESIGN.md:48-52`, `SECURITY_PLAN.md:49`). Unified `scheduled`/`active`/`expired`/`cancelled` states, `1 s` bounded `SKIP LOCKED` worker, `starts_at <= statement_timestamp() < ends_at` query-time predicate, `<= 2 s` healthy target with explicit outage/backlog caveat, and client boundary revalidation. Runtime verification pending Phase 5.
- **I-02 (Outbox Test Path):** **Corrected** (`TESTING_PLAN.md:28-33, 44` uses `set_room_availability` under `quasar_q04_app`).
- **I-03 (Floor-Image Approval):** **Corrected** (`phase_0_4_schema_contract.sql:337-407`, `DATABASE_DESIGN.md:128`, `SECURITY_PLAN.md:51`). Both variants preserved, all 7 selections remain `NULL`, `verify_floor_review_hashes()` validates both source SHA-256s, and `floor_asset_reviews_append_only` blocks review mutation.
- **I-04 (Historical Machine-Specific Links):** **Deferred (Minor, Non-blocking)** — `PHASE_0_1_CORRECTION_REPORT.md` preserved untouched as historical record.

---

## 5. Cross-Document Consistency

- `INTEGRATION_PLAN.md:32-34` defines the authoritative Phase 0–8 gate map and aligns with `PHASE_0_4_CORRECTION_REPORT.md`.
- `API_CONTRACT.md:66-68`, `SECURITY_PLAN.md:43-51`, `DATABASE_DESIGN.md:104-132`, `BACKEND_ARCHITECTURE.md:31-37`, and `ROUTE_UPDATE_DESIGN.md:48-52` are internally consistent on the procedure boundary, Prisma 7 pins, event ownership, lifecycle, and image approval.
- **Minor Consistency Note:** `TESTING_PLAN.md:44` and `PHASE_0_4_CORRECTION_REPORT.md:100-104` accurately reflect that no SQL or tests have been executed.

---

## 6. Git Checkpoint & Change-Scope Verification

- **Baseline Commit:** `dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47` (`chore: establish QUASAR project baseline`) verified present via `git rev-parse --verify`.
- **Working-Tree Scope (`git status --short` / `git diff --stat`):**
  - Modified (12): `INTEGRATION_PLAN.md`, `docs/API_CONTRACT.md`, `docs/BACKEND_ARCHITECTURE.md`, `docs/BACKEND_AUDIT.md`, `docs/DATABASE_DESIGN.md`, `docs/DATA_MIGRATION_PLAN.md`, `docs/FEATURE_INTEGRATION_MATRIX.md`, `docs/ROUTE_ENGINE_DESIGN.md`, `docs/ROUTE_GRAPH_AUDIT.md`, `docs/ROUTE_UPDATE_DESIGN.md`, `docs/SECURITY_PLAN.md`, `docs/TESTING_PLAN.md`.
  - Untracked: `docs/PHASE_0_4_CORRECTION_REPORT.md`, `docs/sql/` (`phase_0_4_schema_contract.sql`).
  - **Zero changes** to `frontend/`, `campus.json`, `overlays/floor-*.jpg`, `package.json`, or historical review files.

---

## 7. Final Phase 1 Readiness Decision

**Phase 1 Readiness: NOT READY.**

Before Phase 1 (Database & Import) can be approved:
1. Fix the invalid `UNIQUE(..., core_id, core_kind)` constraint on `rooms` (`docs/sql/phase_0_4_schema_contract.sql:35`).
2. Move `GRANT SELECT` / `REVOKE` (`:242-243`) after all table definitions (`:356`) and restrict `admin_users` credential visibility from `quasar_q04_app`.
3. Align `nav_edges` / `check_vertical_edge_core()` with `external_stair` (`:64, 391`).
4. Execute `docs/sql/phase_0_4_schema_contract.sql` on a clean PostgreSQL 16 instance (`ON_ERROR_STOP=1`), run the `quasar_q04_app` positive/negative/concurrency/rollback tests, and verify Prisma `7.10.1` introspection.
