-- QUASAR 5.0 — Phase 1 Database Security: 03_schema_access.sql (Revision 4)
-- Execute connected to `quasar_dev` as cluster admin or `quasar_migrator_login` (with `SET ROLE quasar_owner`).
-- Run BEFORE `202612180001_campus_baseline/migration.sql`.

-- Create schema `quasar` owned by `quasar_owner` so migration objects belong to `quasar_owner`.
CREATE SCHEMA IF NOT EXISTS quasar AUTHORIZATION quasar_owner;
ALTER SCHEMA quasar OWNER TO quasar_owner;

-- Remove all PUBLIC privileges on `quasar` and `public` schemas.
REVOKE ALL ON SCHEMA quasar FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- `quasar_owner` owns `quasar` and has full privileges inside it.
GRANT ALL ON SCHEMA quasar TO quasar_owner;

-- Importer and application roles get USAGE only (never CREATE).
GRANT USAGE ON SCHEMA quasar TO quasar_importer, quasar_app;
