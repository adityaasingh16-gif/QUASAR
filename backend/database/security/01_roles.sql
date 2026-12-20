-- QUASAR 5.0 — Phase 1 Database Security: 01_roles.sql (Revision 4)
-- Execute as a cluster administrator (connected to `postgres` or maintenance DB).
-- Target environment: `quasar_dev` (schema `quasar`).
-- Does NOT touch existing validation roles (`quasar_q04_*`) or `quasar_phase04_validation`.
-- Do NOT store passwords in this file; set login passwords separately via `\password` or secret-injected ALTER ROLE.

DO $$
DECLARE
  v_existing text[];
  v_target_roles text[] := ARRAY[
    'quasar_owner',
    'quasar_migrator_login',
    'quasar_importer',
    'quasar_importer_login',
    'quasar_app',
    'quasar_app_login'
  ];
BEGIN
  -- Fail closed before creating ANY role if any target role already exists.
  -- Do not silently reuse an existing role whose attributes/memberships are unreviewed.
  SELECT array_agg(rolname ORDER BY rolname)
  INTO v_existing
  FROM pg_roles
  WHERE rolname = ANY(v_target_roles);

  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'Target role(s) already exist and require explicit review before continuing: %',
      array_to_string(v_existing, ', ');
  END IF;

  -- NOLOGIN object owner: owns database `quasar_dev`, schema `quasar`, tables, and indexes.
  CREATE ROLE quasar_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

  -- Dedicated migration login: runs SQL migrations via explicit `SET ROLE quasar_owner`.
  CREATE ROLE quasar_migrator_login LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;

  -- NOLOGIN importer group role: holds exact INSERT/SELECT (and import_runs column UPDATE) privileges.
  CREATE ROLE quasar_importer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

  -- Temporary importer login: used only for `import-campus.mjs --apply`, then disabled/locked when idle.
  CREATE ROLE quasar_importer_login LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;

  -- NOLOGIN read-only application group role for Phase 1.
  CREATE ROLE quasar_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

  -- Normal runtime application login: inherits `quasar_app` read-only access only.
  CREATE ROLE quasar_app_login LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
END $$;

-- PostgreSQL 16 explicit membership options (INHERIT, SET, ADMIN):
-- 1. Migrator does NOT inherit owner privileges by default; it must explicitly run `SET ROLE quasar_owner`
--    so all created DDL objects are owned by `quasar_owner` (not `quasar_migrator_login` or `postgres`).
GRANT quasar_owner TO quasar_migrator_login WITH INHERIT FALSE, SET TRUE, ADMIN FALSE;

-- 2. Importer login inherits `quasar_importer` privileges; cannot SET ROLE to owner or grant to others.
GRANT quasar_importer TO quasar_importer_login WITH INHERIT TRUE, SET FALSE, ADMIN FALSE;

-- 3. App login inherits `quasar_app` read-only privileges; cannot SET ROLE to owner/importer or migrate.
GRANT quasar_app TO quasar_app_login WITH INHERIT TRUE, SET FALSE, ADMIN FALSE;
