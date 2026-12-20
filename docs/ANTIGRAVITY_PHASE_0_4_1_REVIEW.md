# QUASAR 5.0 — Independent Phase 0.4.1 Architecture & SQL Review

## 1. Executive Verdict

**Verdict: APPROVED WITH CONDITIONS** *(Static DDL and documentation design approved for PostgreSQL 16 execution validation; **Phase 1 remains NOT READY** until PostgreSQL 16 execution and role-level tests pass.)*

Phase 0.4.1 resolves all four SQL and permission defects identified in `docs/ANTIGRAVITY_PHASE_0_4_REVIEW.md` (`C-01` through `C-04`) without reintroducing earlier Phase 0.3/0.4 blockers or modifying any application source, campus data, floor-plan images, or package manifests. Because PostgreSQL 16, `psql`, and Docker were unavailable in this environment, **no SQL compilation, trigger execution, role-level permission test, concurrency test, or Prisma 7 introspection has been run**.

---

## 2. Files Inspected

- `docs/PHASE_0_4_1_CORRECTION_REPORT.md`
- `docs/ANTIGRAVITY_PHASE_0_4_REVIEW.md`
- `docs/ANTIGRAVITY_PHASE_0_3_REVIEW.md`
- `docs/PHASE_0_4_CORRECTION_REPORT.md`
- `docs/sql/phase_0_4_schema_contract.sql` (all 436 lines)
- `docs/DATABASE_DESIGN.md`
- `docs/BACKEND_ARCHITECTURE.md`
- `docs/SECURITY_PLAN.md`
- `docs/DATA_MIGRATION_PLAN.md`
- `docs/TESTING_PLAN.md`
- `INTEGRATION_PLAN.md`
- Git baseline & working tree via `git rev-parse`, `git status --short`, `git diff --stat dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47`, and scratch patch `phase_0_4_working_tree.patch`.

---

## 3. Finding-by-Finding Assessment (C-01 through C-04)

### C-01 — `rooms` `UNIQUE` Constraint
- **Verdict:** **PASS (Static)**
- **Evidence:** `docs/sql/phase_0_4_schema_contract.sql:30-35` removes the non-existent `core_id, core_kind` columns and declares `UNIQUE(id,building_id,floor_id,floor_level)`. All referencing FKs (`nav_nodes:53`, `event_venues:88`) match those exact four columns, and `temporary_conditions:128` / `qr_identities:145` reference `rooms(id)`.

### C-02 — Grant Ordering & `admin_users` Exposure
- **Verdict:** **PASS (Static)**
- **Evidence:**
  - All 24 tables in `quasar_q04` are created before `quasar_q04_app` grants are issued (`:407-423`).
  - `ALTER DEFAULT PRIVILEGES FOR ROLE quasar_q04_owner IN SCHEMA quasar_q04` (`:409-410`) revokes default table and function privileges from `PUBLIC` and `quasar_q04_app`.
  - `REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON ALL TABLES IN SCHEMA quasar_q04 FROM quasar_q04_app` (`:411`), `REVOKE ALL ON TABLE quasar_q04.admin_users FROM quasar_q04_app` (`:412`), and column-level `GRANT SELECT (id, role, is_active) ON TABLE quasar_q04.admin_users TO quasar_q04_app` (`:413`) prevent broad table-level exposure of `admin_users`.
  - Explicit `GRANT SELECT ON TABLE ... TO quasar_q04_app` (`:414-423`) covers all remaining 23 tables (including `admin_sessions`, `media_assets`, `floor_asset_variants`, `floor_asset_reviews`, and `floor_asset_selections`).
  - `outbox_state`, `outbox_events`, `data_revisions`, `audit_logs`, `append_outbox_batch`, `record_mutation`, and `set_room_availability` retain their `NOLOGIN` owner, `SECURITY DEFINER`, `PUBLIC` revocation, and `audit_logs_id_seq` (`:348`) boundaries.

### C-03 — Navigation Core Type Consistency
- **Verdict:** **PASS (Static)**
- **Evidence:** `nav_nodes:50`, `nav_edges:63-65`, and `check_vertical_edge_core()` (`:386-387`) are now aligned: `lift` edges require `core_kind = 'lift'`, and `stair` edges allow `core_kind IN ('stair','external_stair')`. `vertical_cores` (`:36-38`) and `vertical_core_landings` (`:39-43`) enforce building/floor/core consistency, while `MS` (`external_stair`) remains non-routable until surveyed (`DATA_MIGRATION_PLAN.md:56`).

### C-04 — Reverse-Side Graph Integrity
- **Verdict:** **PASS (Static)**
- **Evidence:**
  - `vertical_edge_core_guard` (`:394-395`) and `vertical_node_edge_core_guard` (`:396-397`) both use valid PostgreSQL 16 `CREATE CONSTRAINT TRIGGER ... AFTER ... DEFERRABLE INITIALLY DEFERRED FOR EACH ROW` syntax.
  - Paired updates to `nav_nodes` and `nav_edges` inside one transaction are deferred until `COMMIT`, while unpaired updates that leave any vertical edge mismatched are rejected at `COMMIT` (`:376-391`).
  - `nav_edges` FKs (`:66-67`) use `ON DELETE RESTRICT`, preventing deletion of referenced `nav_nodes`.

---

## 4. Additional Findings Discovered (Full SQL Contract Audit)

1. **[Minor — `docs/sql/phase_0_4_schema_contract.sql:187` vs `:154`]**: `data_revisions` seeds `'map'` (`:154`), whereas `append_outbox_batch` (`:187`) checks `item->>'domain' NOT IN ('campus','directory','navigation','conditions','events','announcements','identity')` and omits `'map'`. Any `'map'` outbox event (e.g., floor asset selection) would be rejected until `'map'` is added to the allowlist.
2. **[Minor — `docs/PHASE_0_4_1_CORRECTION_REPORT.md:15, 36`]**: The report states "23 tables" / "22 domain/session/asset tables"; the SQL contract actually creates **24 tables** (`admin_users` + 23 explicitly `SELECT`-granted tables).
3. **[Minor — `docs/sql/phase_0_4_schema_contract.sql:379-388`]**: `check_vertical_edge_core()` scans all vertical `nav_edges` on each row trigger invocation; acceptable for ~30 vertical edges, though filtering by `TG_TABLE_NAME` / `NEW` is cleaner in production.

---

## 5. Previous Blocker Regression Check

All prior Phase 0.3 / 0.4 controls remain intact:
- Contiguous `outbox_state` + `append_outbox_batch` + `record_mutation` + `set_room_availability` (`:159-244`).
- Prisma `7.10.1` + `pg@8.23.1` + Node 24 LTS + PostgreSQL 16 alignment (`DATABASE_DESIGN.md:118`).
- Event ownership & `assert_event_manager` (`:71-81, 292-309`).
- Lifecycle worker cadence (`1 s`), query-time effectiveness, and `<= 2 s` healthy target (`ROUTE_UPDATE_DESIGN.md:48-52`).
- Hashed `admin_sessions` (`token_key_id`, `token_hmac_sha256`, `csrf_hmac_sha256`) (`:316-321`).
- Append-only `floor_asset_reviews` + `floor_asset_selections` left unseeded (`:332-368, 399-405`).

---

## 6. Git & Change-Scope Verification

- **Baseline Commit:** `dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47` verified present.
- **External Patch:** `phase_0_4_working_tree.patch` verified present in agent scratch.
- **Working Tree:** Modified files remain strictly scoped to `INTEGRATION_PLAN.md` and `docs/*.md`; untracked files are `docs/ANTIGRAVITY_PHASE_0_4_REVIEW.md`, `docs/PHASE_0_4_1_CORRECTION_REPORT.md`, `docs/PHASE_0_4_CORRECTION_REPORT.md`, and `docs/sql/phase_0_4_schema_contract.sql`. **Zero** changes to `frontend/`, `campus.json`, `overlays/floor-*.jpg`, `package.json`, lockfiles, or historical reviews.

---

## 7. Static Checks vs. Runtime Checks

| Check | Status | Notes |
|---|---|---|
| Static DDL, FK, trigger, and grant audit | **PASS (with 3 minor notes)** | Verified line by line in `docs/sql/phase_0_4_schema_contract.sql`. |
| Cross-document & Git scope verification | **PASS** | Baseline intact; zero unintended edits. |
| PostgreSQL 16 DDL compilation (`ON_ERROR_STOP=1`) | **NOT RUN** | `psql` and Docker unavailable in environment. |
| Role-level DML/grant/trigger/concurrency tests | **NOT RUN** | Requires live PostgreSQL 16 instance. |
| Prisma `7.10.1` `db pull` introspection | **NOT RUN** | Requires live PostgreSQL 16 instance. |

---

## 8. Mandatory Corrective Actions Before Phase 1 Sign-Off

1. Add `'map'` to the `append_outbox_batch` domain allowlist (`docs/sql/phase_0_4_schema_contract.sql:187`) when preparing the Phase 1 production migration.
2. Execute `docs/sql/phase_0_4_schema_contract.sql` on a fresh PostgreSQL 16 instance with `ON_ERROR_STOP=1` and run all positive/negative/concurrency/trigger tests in `docs/TESTING_PLAN.md` §2.3 & §Phase 0.4.1.
3. Run Prisma `7.10.1` introspection (`prisma db pull`) against PostgreSQL 16 to confirm raw-SQL vs. Prisma schema boundaries.

---

## 9. Final Phase 1 Readiness

**Ready for PostgreSQL 16 Execution Validation: YES.**  
**Phase 1 Implementation Readiness: NOT READY** until PostgreSQL 16 execution, role-level tests, and Prisma `7.10.1` introspection evidence are recorded.
