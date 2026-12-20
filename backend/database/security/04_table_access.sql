-- QUASAR 5.0 — Phase 1 Database Security: 04_table_access.sql (Revision 4)
-- Execute connected to `quasar_dev` as `quasar_owner` (via `SET ROLE quasar_owner` as `quasar_migrator_login`)
-- AFTER `202612180001_campus_baseline/migration.sql` has created all 15 tables.
-- Derived strictly from `backend/src/import/persist-campus.mjs` and `backend/src/import/campus-bundle.mjs`.

-- 1. Ensure PUBLIC has zero privileges on any table or sequence in `quasar`.
REVOKE ALL ON ALL TABLES IN SCHEMA quasar FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA quasar FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA quasar FROM PUBLIC;

-- 2. Reset any accidental grants on `quasar_app` and `quasar_importer` before applying least-privilege grants.
REVOKE ALL ON ALL TABLES IN SCHEMA quasar FROM quasar_app, quasar_importer;

-- 3. Runtime Application (`quasar_app`): strictly read-only SELECT across all 15 Phase 1 campus tables.
--    No INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, or TRIGGER privileges.
GRANT SELECT ON TABLE
  quasar.source_documents,
  quasar.import_runs,
  quasar.source_records,
  quasar.campuses,
  quasar.buildings,
  quasar.floors,
  quasar.rooms,
  quasar.unlocated_spaces,
  quasar.vertical_cores,
  quasar.vertical_core_landings,
  quasar.nav_nodes,
  quasar.nav_edges,
  quasar.nav_edge_via_points,
  quasar.media_assets,
  quasar.floor_asset_variants
TO quasar_app;

-- 4. Campus Importer (`quasar_importer`):
--    `persist-campus.mjs` executes `INSERT ... ON CONFLICT DO NOTHING` and `SELECT` on the 14 data tables.
--    It never executes UPDATE, DELETE, or TRUNCATE on those 14 tables.
GRANT SELECT, INSERT ON TABLE
  quasar.source_documents,
  quasar.source_records,
  quasar.campuses,
  quasar.buildings,
  quasar.floors,
  quasar.rooms,
  quasar.unlocated_spaces,
  quasar.vertical_cores,
  quasar.vertical_core_landings,
  quasar.nav_nodes,
  quasar.nav_edges,
  quasar.nav_edge_via_points,
  quasar.media_assets,
  quasar.floor_asset_variants
TO quasar_importer;

--    `persist-campus.mjs` inserts `import_runs (document_id, status)` with `RETURNING id`,
--    then updates `(status, finished_at, counts)` `WHERE id = $1`.
--    Grant strictly minimal column-level privileges (no table-wide SELECT/INSERT/UPDATE, no UPDATE on `issues`).
GRANT SELECT (id) ON TABLE quasar.import_runs TO quasar_importer;
GRANT INSERT (document_id, status) ON TABLE quasar.import_runs TO quasar_importer;
GRANT UPDATE (status, finished_at, counts) ON TABLE quasar.import_runs TO quasar_importer;

-- 5. Note on sequences: Phase 1 baseline uses `text` and `uuid DEFAULT gen_random_uuid()` PKs;
--    no sequences exist in `quasar`, so no sequence grants are issued.
