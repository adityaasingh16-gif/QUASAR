# QUASAR 5.0 — Phase 0.4.1 Targeted SQL & Documentation Correction Report

**Project:** `QUASAR5-Campus-Wayfinding-Project`  
**Git Baseline:** `dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47` (`main`)  
**Pre-Edit Recovery Patch:** `phase_0_4_working_tree.patch` (108,186 bytes, saved in agent scratch)  
**Phase 1 Readiness:** **NOT READY** (PostgreSQL 16 / `psql` / Docker unavailable for runtime SQL validation)

---

## 1. Findings & Resolutions (`ANTIGRAVITY_PHASE_0_4_REVIEW.md`)

| Finding | Severity | Resolution Status | Summary of Correction |
|---|---|---|---|
| **C-01** (`rooms` invalid `UNIQUE` constraint) | Critical | **Resolved (Static)** | Removed non-existent `core_id, core_kind` from `rooms` (`docs/sql/phase_0_4_schema_contract.sql:35`), retaining `UNIQUE(id,building_id,floor_id,floor_level)` which is the exact key referenced by `nav_nodes:53` and `event_venues:87`. |
| **C-02** (Grant ordering & `admin_users` exposure) | Critical | **Resolved (Static)** | Moved `quasar_q04_app` grants to `:407-423` after all 23 tables exist (including `admin_sessions`, `media_assets`, `floor_asset_*`). Added `ALTER DEFAULT PRIVILEGES` revocations (`:409-410`), replaced broad `SELECT ON ALL TABLES` with explicit table grants (`:414-423`), and restricted `admin_users` to column-level `GRANT SELECT (id, role, is_active)` (`:412-413`). |
| **C-03** (Navigation core type inconsistency) | Important | **Resolved (Static)** | Aligned `nav_edges` (`:63-65`) and `check_vertical_edge_core()` (`:376-391`) with `nav_nodes:50`: `lift` edges require `core_kind = 'lift'`, and `stair` edges allow `core_kind IN ('stair','external_stair')` while `MS` remains non-routable until surveyed. |
| **C-04** (Reverse-side graph integrity on `nav_nodes` update) | Important | **Resolved (Static)** | Converted `vertical_edge_core_guard` to `DEFERRABLE INITIALLY DEFERRED` (`:394-395`) and added `vertical_node_edge_core_guard AFTER UPDATE ON quasar_q04.nav_nodes DEFERRABLE INITIALLY DEFERRED` (`:396-397`). Paired node+edge updates in one transaction succeed; unpaired node changes fail at `COMMIT`. `ON DELETE RESTRICT` on `nav_edges` prevents deleting referenced nodes. |

---

## 2. Exact Files & SQL Sections Changed

- `docs/sql/phase_0_4_schema_contract.sql`: `:35` (`rooms` `UNIQUE`), `:63-65` (`nav_edges` core-kind check), `:241-256` (removed premature grant/check block), `:371-436` (deferred `check_vertical_edge_core` + `nav_nodes` trigger, `ALTER DEFAULT PRIVILEGES`, column-level `admin_users` grant, explicit post-DDL table grants, and post-grant `quasar_q04_app` verification block).
- `docs/DATABASE_DESIGN.md`: §Phase 0.4.1 Schema & Grant Corrections.
- `docs/BACKEND_ARCHITECTURE.md`: §Phase 0.4 enforcement addendum (grant ordering & `admin_users` column restriction).
- `docs/SECURITY_PLAN.md`: §Phase 0.4 event assignment enforcement (revoked broad `admin_users` `SELECT`, `ALTER DEFAULT PRIVILEGES`, post-DDL grants).
- `docs/DATA_MIGRATION_PLAN.md`: §Phase 0.4 import and floor asset gate (`rooms` `UNIQUE` & `stair`/`external_stair` alignment).
- `docs/TESTING_PLAN.md`: §Phase 0.4.1 SQL regression tests (C-01 through C-04).
- `INTEGRATION_PLAN.md`: §Phase 0–8 gates (Phase 0.4.1 status note).

---

## 3. Permissions Before & After Correction

- **Before:** `GRANT SELECT ON ALL TABLES ... TO quasar_q04_app` ran at `:242` before `admin_sessions` and `floor_asset_*` existed (leaving them unreadable), and exposed all `admin_users` columns.
- **After:** `ALTER DEFAULT PRIVILEGES` revokes default table/function grants from `PUBLIC` and `quasar_q04_app`; `REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON ALL TABLES` is enforced; `admin_users` allows `SELECT (id, role, is_active)` only; and explicit `GRANT SELECT ON TABLE ...` covers all 22 domain/session/asset tables after creation. Outbox, counter, audit, and mutation procedure boundaries remain unchanged.

---

## 4. Validation Status & Remaining Limitations

- **Executed Checks:** Git baseline/diff verification (`dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47`), `Get-Command psql,docker` availability check, and full static DDL/documentation inspection.
- **Unperformed Checks (PostgreSQL 16 Unavailable):** `psql` and Docker are not installed in this environment. No SQL DDL was compiled or executed, no role-level tests ran, and no Prisma `7.10.1` introspection was performed.
- **Project Preservation Confirmation:** Zero changes to `frontend/`, `campus.json`, `overlays/floor-*.jpg`, `package.json`, lockfiles, or historical Codex/Antigravity review files.
- **Readiness:** Ready for independent Phase 0.4.1 review; **Phase 1 remains NOT READY** until PostgreSQL 16 execution and role-level tests pass.
