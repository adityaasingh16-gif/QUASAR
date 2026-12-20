-- QUASAR 5.0 — Phase 1 Database Security: 02_database_access.sql (Revision 4)
-- Execute as a cluster administrator AFTER `01_roles.sql` and `createdb` / `CREATE DATABASE`.
-- Note: `CREATE DATABASE quasar_dev WITH OWNER = quasar_owner ENCODING = 'UTF8' TEMPLATE = template0;`
-- (or `createdb -U postgres -O quasar_owner -E UTF8 -T template0 quasar_dev`)
-- must be run outside a transaction block before this script.

-- Lock down PUBLIC access on `quasar_dev` (including TEMP, CREATE, and CONNECT).
REVOKE ALL ON DATABASE quasar_dev FROM PUBLIC;

-- Allow `quasar_owner` full database ownership privileges (CREATE schema, CONNECT, TEMP).
GRANT ALL ON DATABASE quasar_dev TO quasar_owner;

-- Allow `quasar_migrator_login` direct CONNECT (membership in `quasar_owner` uses `INHERIT FALSE`).
GRANT CONNECT ON DATABASE quasar_dev TO quasar_migrator_login;

-- Grant CONNECT to group roles only; `quasar_importer_login` and `quasar_app_login` inherit
-- CONNECT via their respective group role memberships (`WITH INHERIT TRUE`).
GRANT CONNECT ON DATABASE quasar_dev TO quasar_importer, quasar_app;
