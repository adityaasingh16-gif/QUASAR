# QUASAR 5.0 — Phase 0.4.3 PostgreSQL Execution Defect Correction Report

**Project:** `QUASAR5-Campus-Wayfinding-Project`  
**Target File:** `docs/sql/phase_0_4_schema_contract.sql`  
**Final Status:** **READY FOR RETRY IN POSTGRESQL 16** *(Static DDL defects resolved; runtime PostgreSQL 16 execution still required.)*

---

## 1. Exact Root Cause

The first PostgreSQL 16.16 `--single-transaction` execution of `docs/sql/phase_0_4_schema_contract.sql` failed with:

```
ERROR: there is no unique constraint matching given keys for referenced table "vertical_cores"
```

At line 135, `temporary_conditions` declares:
```sql
FOREIGN KEY(core_id,core_kind) REFERENCES quasar_q04.vertical_cores(id,kind) ON DELETE RESTRICT
```
However, `vertical_cores` (lines 36–38) only declared `PRIMARY KEY(id)`, `UNIQUE(id,building_id)`, and `UNIQUE(id,building_id,kind)`. PostgreSQL requires an exact `PRIMARY KEY` or `UNIQUE` constraint on `(id, kind)` to support that composite foreign key.

---

## 2. SQL Correction

Updated `quasar_q04.vertical_cores` at `docs/sql/phase_0_4_schema_contract.sql:38` to add `UNIQUE(id,kind)` while preserving `PRIMARY KEY(id)`, `UNIQUE(id,building_id)`, and `UNIQUE(id,building_id,kind)`:

```sql
CREATE TABLE quasar_q04.vertical_cores(
 id text PRIMARY KEY, building_id text NOT NULL REFERENCES quasar_q04.buildings(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('stair','external_stair','lift')), UNIQUE(id,kind), UNIQUE(id,building_id), UNIQUE(id,building_id,kind));
```

This preserves `core_kind` type integrity for `lift_outage` (`core_kind='lift'`) and `stair_closure` (`core_kind IN ('stair','external_stair')`) in `temporary_conditions:135-139`.

---

## 3. Full Foreign-Key Audit Results

All **39** `FOREIGN KEY` / `REFERENCES` clauses in `docs/sql/phase_0_4_schema_contract.sql` were audited for table creation order, column existence, exact matching `PK`/`UNIQUE` key, type/order alignment, and intentional `MATCH SIMPLE` nullable behavior:

- `floors(building_id)` → `buildings(id)` (`PK :26`) — **PASS**
- `rooms(floor_id,building_id,floor_level)` → `floors(id,building_id,level)` (`UNIQUE :29`) — **PASS**
- `vertical_cores(building_id)` → `buildings(id)` (`PK :26`) — **PASS**
- `vertical_core_landings(core_id,building_id)` → `vertical_cores(id,building_id)` (`UNIQUE :38`); `(floor_id,building_id,floor_level)` → `floors(id,building_id,level)` (`UNIQUE :29`) — **PASS**
- `nav_nodes`: `floors` (`UNIQUE :29`), `rooms` (`UNIQUE :35`), `vertical_cores(id,building_id,kind)` (`UNIQUE :38`), `vertical_core_landings` (`UNIQUE :41`) — **PASS**
- `nav_edges`: `node_a`/`node_b` → `nav_nodes` (`UNIQUE :56`), `core_id,building_id,core_kind` → `vertical_cores` (`UNIQUE :38`) — **PASS**
- `events` & `event_manager_assignments` → `admin_users(id)` (`PK :24`), `events(id)` (`PK :73`) — **PASS**
- `event_venues` & `event_nav_nodes`: `floors` (`UNIQUE :29`), `rooms` (`UNIQUE :35`), deferred reciprocal `event_venues(event_id,id)` (`UNIQUE :89`) ↔ `event_nav_nodes(event_id,id,building_id,floor_id,floor_level)` (`UNIQUE :98`) — **PASS**
- `event_nav_edges`: `nav_nodes` (`UNIQUE :56`), `event_nav_nodes` (`UNIQUE :98`) — **PASS**
- `temporary_conditions`: `events(id)` (`PK :73`), `rooms(id)` (`PK :31`), `nav_edges(id)` (`PK :58`), `nav_nodes(id,kind)` (`UNIQUE :56`), **`vertical_cores(id,kind)` (`UNIQUE :38`, fixed)**, `event_nav_nodes(event_id,id)` (`UNIQUE :98`), `event_nav_edges(event_id,id)` (`UNIQUE :121`) — **PASS (after fix)**
- `qr_identities`: `rooms(id)` (`PK :31`), `event_venues(id)` (`PK :84`), `(entrance_node_id,entrance_kind)` → `nav_nodes(id,kind)` (`UNIQUE :56`, `MATCH SIMPLE`) — **PASS**
- `audit_logs` & `outbox_events`: `admin_users(id)` (`PK :24`), `data_revisions(domain)` (`PK :154`) — **PASS**
- `admin_sessions`: `admin_users(id)` (`PK :24`) — **PASS**
- `floor_asset_variants`, `floor_asset_reviews`, `floor_asset_selections`: `floors(id)`, `media_assets(id)`, `admin_users(id)`, `floor_asset_variants(floor_id,id)` (`UNIQUE :331`), `floor_asset_reviews(id,floor_id,variant_id,decision)` (`UNIQUE :342`) — **PASS**

No other missing `UNIQUE` constraints or invalid FKs were found.

---

## 4. Other Execution Risks & Transaction Safety Notes

1. **Failed-Transaction Cleanup Verification Before Retry:** Because the previous execution used `--single-transaction`, PostgreSQL rolled back the entire transaction on the error. Before retrying in the validation database, confirm that neither `quasar_q04` schema nor `quasar_q04_*` roles exist (`\dn quasar_q04` and `\du quasar_q04*`); if any were left from an earlier non-transactional run, investigate before retrying. Do not drop the validation database.
2. **Future Phase 1/5 Trigger Invoker Privileges:** Constraint/before-insert trigger functions (`check_event_venue_node_pairs`, `check_vertical_edge_core`, `verify_floor_review_hashes`) are currently `SECURITY INVOKER` (default). When Phase 1/5 adds `SECURITY DEFINER` procedures owned by `quasar_q04_mutation_owner` that write to `event_venues`, `event_nav_nodes`, `nav_nodes`, `nav_edges`, or `floor_asset_reviews`, those procedures will need `SELECT` grants on the referenced tables for `quasar_q04_mutation_owner` (or the trigger functions should be `SECURITY DEFINER` owned by `quasar_q04_owner`). This does not affect the current Phase 0.4.3 contract execution.

---

## 5. Files Modified & Checks

- **Modified:** `docs/sql/phase_0_4_schema_contract.sql` (`:38`, added `UNIQUE(id,kind)` on `vertical_cores`).
- **Created:** `docs/PHASE_0_4_3_CORRECTION_REPORT.md`.
- **Unchanged:** `frontend/`, `campus.json`, floor-plan overlays, `package.json`, lockfiles, and historical review reports.
- **Static Checks Performed:** Full 39-FK audit, DDL dependency/trigger/grant/sequence review, and `git diff --check`.
- **Runtime Tests Not Yet Performed:** PostgreSQL 16 `--single-transaction` re-execution (`psql` is not installed on this local machine), role-level DML/grant tests, concurrency tests, and Prisma `7.10.1` introspection.

**Final Status: READY FOR RETRY IN POSTGRESQL 16**
