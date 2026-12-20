-- QUASAR 5.0 — Phase 1 Database Security: 06_verify_access.sql (Revision 4)
-- Executable verification script for `quasar_dev` (`ON_ERROR_STOP=1`).
-- Run as a PostgreSQL superuser (`-U postgres`) because controlled tests switch to `quasar_owner`, `quasar_app_login`, and `quasar_importer_login`.
-- Does NOT modify `quasar_phase04_validation` or `quasar_q04_*` roles.

\set ON_ERROR_STOP on

-- 1. Verify target database and schema exist.
DO $$
BEGIN
  IF current_database() <> 'quasar_dev' THEN
    RAISE EXCEPTION 'Verification must run against quasar_dev, got %', current_database();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'quasar') THEN
    RAISE EXCEPTION 'Schema quasar does not exist';
  END IF;
END $$;

-- 2. Verify all six expected role attributes (LOGIN/NOLOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS).
DO $$
DECLARE
  v_expected record;
  v_actual record;
BEGIN
  FOR v_expected IN
    SELECT * FROM (VALUES
      ('quasar_owner',          false),
      ('quasar_migrator_login', true),
      ('quasar_importer',       false),
      ('quasar_importer_login', true),
      ('quasar_app',            false),
      ('quasar_app_login',      true)
    ) AS t(rolname, can_login)
  LOOP
    SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
    INTO v_actual
    FROM pg_roles
    WHERE rolname = v_expected.rolname;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Expected role % does not exist', v_expected.rolname;
    END IF;
    IF v_actual.rolcanlogin <> v_expected.can_login THEN
      RAISE EXCEPTION 'Role % rolcanlogin is %, expected %', v_expected.rolname, v_actual.rolcanlogin, v_expected.can_login;
    END IF;
    IF v_actual.rolsuper OR v_actual.rolcreatedb OR v_actual.rolcreaterole OR v_actual.rolreplication OR v_actual.rolbypassrls THEN
      RAISE EXCEPTION 'Role % has excessive cluster privilege flags', v_expected.rolname;
    END IF;
  END LOOP;
END $$;

-- 3. Verify exact PostgreSQL 16 membership options and absence of indirect owner/migrator membership.
DO $$
BEGIN
  -- migrator -> owner: INHERIT FALSE, SET TRUE, ADMIN FALSE
  IF NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles u ON u.oid = m.member
    WHERE r.rolname = 'quasar_owner'
      AND u.rolname = 'quasar_migrator_login'
      AND NOT m.inherit_option
      AND m.set_option
      AND NOT m.admin_option
  ) THEN
    RAISE EXCEPTION 'quasar_migrator_login -> quasar_owner must be INHERIT FALSE, SET TRUE, ADMIN FALSE';
  END IF;

  -- importer_login -> importer: INHERIT TRUE, SET FALSE, ADMIN FALSE
  IF NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles u ON u.oid = m.member
    WHERE r.rolname = 'quasar_importer'
      AND u.rolname = 'quasar_importer_login'
      AND m.inherit_option
      AND NOT m.set_option
      AND NOT m.admin_option
  ) THEN
    RAISE EXCEPTION 'quasar_importer_login -> quasar_importer must be INHERIT TRUE, SET FALSE, ADMIN FALSE';
  END IF;

  -- app_login -> app: INHERIT TRUE, SET FALSE, ADMIN FALSE
  IF NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles u ON u.oid = m.member
    WHERE r.rolname = 'quasar_app'
      AND u.rolname = 'quasar_app_login'
      AND m.inherit_option
      AND NOT m.set_option
      AND NOT m.admin_option
  ) THEN
    RAISE EXCEPTION 'quasar_app_login -> quasar_app must be INHERIT TRUE, SET FALSE, ADMIN FALSE';
  END IF;

  -- No direct or indirect owner/migrator membership for app_login or importer_login.
  IF pg_has_role('quasar_app_login', 'quasar_owner', 'MEMBER')
     OR pg_has_role('quasar_app_login', 'quasar_migrator_login', 'MEMBER')
     OR pg_has_role('quasar_app_login', 'quasar_importer', 'MEMBER')
     OR pg_has_role('quasar_importer_login', 'quasar_owner', 'MEMBER')
     OR pg_has_role('quasar_importer_login', 'quasar_migrator_login', 'MEMBER')
     OR pg_has_role('quasar_importer_login', 'quasar_app', 'MEMBER') THEN
    RAISE EXCEPTION 'Unexpected indirect role membership detected for app/importer login';
  END IF;
END $$;

-- 4. Verify database CONNECT (inherited for app/importer logins), schema ownership, USAGE/CREATE, and 15 tables owned by `quasar_owner`.
DO $$
DECLARE
  v_owner text;
  v_expected_tables text[] := ARRAY[
    'source_documents','import_runs','source_records','campuses','buildings',
    'floors','rooms','unlocated_spaces','vertical_cores','vertical_core_landings',
    'nav_nodes','nav_edges','nav_edge_via_points','media_assets','floor_asset_variants'
  ];
  v_missing text[];
  v_bad_owner text[];
BEGIN
  IF pg_get_userbyid((SELECT datdba FROM pg_database WHERE datname = 'quasar_dev')) <> 'quasar_owner' THEN
    RAISE EXCEPTION 'Database quasar_dev must be owned by quasar_owner';
  END IF;

  IF NOT has_database_privilege('quasar_migrator_login', 'quasar_dev', 'CONNECT')
     OR NOT has_database_privilege('quasar_importer_login', 'quasar_dev', 'CONNECT')
     OR NOT has_database_privilege('quasar_app_login', 'quasar_dev', 'CONNECT') THEN
    RAISE EXCEPTION 'One or more login roles lack effective CONNECT on quasar_dev';
  END IF;

  IF has_database_privilege('public', 'quasar_dev', 'CONNECT')
     OR has_database_privilege('public', 'quasar_dev', 'TEMP')
     OR has_database_privilege('public', 'quasar_dev', 'CREATE')
     OR has_database_privilege('quasar_app_login', 'quasar_dev', 'CREATE')
     OR has_database_privilege('quasar_importer_login', 'quasar_dev', 'CREATE') THEN
    RAISE EXCEPTION 'Excessive database-level privileges detected on quasar_dev';
  END IF;

  SELECT pg_get_userbyid(nspowner) INTO v_owner FROM pg_namespace WHERE nspname = 'quasar';
  IF v_owner <> 'quasar_owner' THEN
    RAISE EXCEPTION 'Schema quasar owner is %, expected quasar_owner', v_owner;
  END IF;

  IF NOT has_schema_privilege('quasar_app_login', 'quasar', 'USAGE')
     OR has_schema_privilege('quasar_app_login', 'quasar', 'CREATE')
     OR NOT has_schema_privilege('quasar_importer_login', 'quasar', 'USAGE')
     OR has_schema_privilege('quasar_importer_login', 'quasar', 'CREATE') THEN
    RAISE EXCEPTION 'Invalid schema USAGE/CREATE privileges on quasar';
  END IF;

  SELECT array_agg(t) INTO v_missing
  FROM unnest(v_expected_tables) AS t
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_tables WHERE schemaname = 'quasar' AND tablename = t
  );
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing expected tables in quasar: %', array_to_string(v_missing, ', ');
  END IF;

  SELECT array_agg(tablename ORDER BY tablename) INTO v_bad_owner
  FROM pg_tables
  WHERE schemaname = 'quasar' AND tableowner <> 'quasar_owner';
  IF v_bad_owner IS NOT NULL THEN
    RAISE EXCEPTION 'Tables in quasar not owned by quasar_owner: %', array_to_string(v_bad_owner, ', ');
  END IF;
END $$;

-- 5. Verify PUBLIC has zero privileges on schemas, tables, sequences, and functions in `quasar`.
DO $$
BEGIN
  IF has_schema_privilege('public', 'quasar', 'USAGE')
     OR has_schema_privilege('public', 'quasar', 'CREATE')
     OR has_schema_privilege('public', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'PUBLIC has unexpected schema privilege';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE grantee = 'PUBLIC' AND table_schema = 'quasar'
  ) THEN
    RAISE EXCEPTION 'PUBLIC has unexpected table privileges in schema quasar';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.role_usage_grants
    WHERE grantee = 'PUBLIC' AND object_schema = 'quasar' AND object_type = 'SEQUENCE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC has unexpected sequence privileges in schema quasar';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.role_routine_grants
    WHERE grantee = 'PUBLIC' AND routine_schema = 'quasar'
  ) THEN
    RAISE EXCEPTION 'PUBLIC has unexpected routine privileges in schema quasar';
  END IF;
END $$;

-- 6. Catalog privilege matrix checks for ALL 15 tables (`quasar_app_login` and `quasar_importer_login`).
DO $$
DECLARE
  v_data_tables text[] := ARRAY[
    'source_documents','source_records','campuses','buildings','floors','rooms',
    'unlocated_spaces','vertical_cores','vertical_core_landings','nav_nodes',
    'nav_edges','nav_edge_via_points','media_assets','floor_asset_variants'
  ];
  v_all_tables text[] := v_data_tables || ARRAY['import_runs'];
  t text;
  c text;
  v_allowed_select_cols text[] := ARRAY['id'];
  v_denied_select_cols  text[] := ARRAY['document_id','started_at','finished_at','status','counts','issues'];
  v_allowed_insert_cols text[] := ARRAY['document_id','status'];
  v_denied_insert_cols  text[] := ARRAY['id','started_at','finished_at','counts','issues'];
  v_allowed_update_cols text[] := ARRAY['status','finished_at','counts'];
  v_denied_update_cols  text[] := ARRAY['id','document_id','started_at','issues'];
BEGIN
  -- quasar_app_login: SELECT only on all 15 tables.
  FOREACH t IN ARRAY v_all_tables LOOP
    IF NOT has_table_privilege('quasar_app_login', 'quasar.' || t, 'SELECT') THEN
      RAISE EXCEPTION 'quasar_app_login lacks SELECT on quasar.%', t;
    END IF;
    IF has_table_privilege('quasar_app_login', 'quasar.' || t, 'INSERT')
       OR has_table_privilege('quasar_app_login', 'quasar.' || t, 'UPDATE')
       OR has_table_privilege('quasar_app_login', 'quasar.' || t, 'DELETE')
       OR has_table_privilege('quasar_app_login', 'quasar.' || t, 'TRUNCATE') THEN
      RAISE EXCEPTION 'quasar_app_login has forbidden write privilege on quasar.%', t;
    END IF;
  END LOOP;

  -- quasar_importer_login: SELECT + INSERT only on the 14 data tables.
  FOREACH t IN ARRAY v_data_tables LOOP
    IF NOT has_table_privilege('quasar_importer_login', 'quasar.' || t, 'SELECT')
       OR NOT has_table_privilege('quasar_importer_login', 'quasar.' || t, 'INSERT') THEN
      RAISE EXCEPTION 'quasar_importer_login lacks SELECT/INSERT on quasar.%', t;
    END IF;
    IF has_table_privilege('quasar_importer_login', 'quasar.' || t, 'UPDATE')
       OR has_table_privilege('quasar_importer_login', 'quasar.' || t, 'DELETE')
       OR has_table_privilege('quasar_importer_login', 'quasar.' || t, 'TRUNCATE') THEN
      RAISE EXCEPTION 'quasar_importer_login has forbidden UPDATE/DELETE/TRUNCATE on quasar.%', t;
    END IF;
  END LOOP;

  -- quasar_importer_login on import_runs: strictly column-level privileges (no table-wide SELECT/INSERT/UPDATE, no DELETE/TRUNCATE).
  IF has_table_privilege('quasar_importer_login', 'quasar.import_runs', 'DELETE')
     OR has_table_privilege('quasar_importer_login', 'quasar.import_runs', 'TRUNCATE') THEN
    RAISE EXCEPTION 'quasar_importer_login must not have DELETE/TRUNCATE on quasar.import_runs';
  END IF;

  -- Ensure no unrestricted table-level SELECT/INSERT/UPDATE grant exists in information_schema.
  IF EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE grantee IN ('quasar_importer', 'quasar_importer_login')
      AND table_schema = 'quasar'
      AND table_name = 'import_runs'
      AND privilege_type IN ('SELECT', 'INSERT', 'UPDATE')
  ) THEN
    RAISE EXCEPTION 'quasar_importer must not have table-wide SELECT/INSERT/UPDATE on quasar.import_runs';
  END IF;

  FOREACH c IN ARRAY v_allowed_select_cols LOOP
    IF NOT has_column_privilege('quasar_importer_login', 'quasar.import_runs', c, 'SELECT') THEN
      RAISE EXCEPTION 'quasar_importer_login lacks SELECT(%) on quasar.import_runs', c;
    END IF;
  END LOOP;
  FOREACH c IN ARRAY v_denied_select_cols LOOP
    IF has_column_privilege('quasar_importer_login', 'quasar.import_runs', c, 'SELECT') THEN
      RAISE EXCEPTION 'quasar_importer_login must not have SELECT(%) on quasar.import_runs', c;
    END IF;
  END LOOP;

  FOREACH c IN ARRAY v_allowed_insert_cols LOOP
    IF NOT has_column_privilege('quasar_importer_login', 'quasar.import_runs', c, 'INSERT') THEN
      RAISE EXCEPTION 'quasar_importer_login lacks INSERT(%) on quasar.import_runs', c;
    END IF;
  END LOOP;
  FOREACH c IN ARRAY v_denied_insert_cols LOOP
    IF has_column_privilege('quasar_importer_login', 'quasar.import_runs', c, 'INSERT') THEN
      RAISE EXCEPTION 'quasar_importer_login must not have INSERT(%) on quasar.import_runs', c;
    END IF;
  END LOOP;

  FOREACH c IN ARRAY v_allowed_update_cols LOOP
    IF NOT has_column_privilege('quasar_importer_login', 'quasar.import_runs', c, 'UPDATE') THEN
      RAISE EXCEPTION 'quasar_importer_login lacks UPDATE(%) on quasar.import_runs', c;
    END IF;
  END LOOP;
  FOREACH c IN ARRAY v_denied_update_cols LOOP
    IF has_column_privilege('quasar_importer_login', 'quasar.import_runs', c, 'UPDATE') THEN
      RAISE EXCEPTION 'quasar_importer_login must not have UPDATE(%) on quasar.import_runs', c;
    END IF;
  END LOOP;
END $$;

-- 7. Verify global default function ACL for `quasar_owner` (no PUBLIC EXECUTE on future functions)
--    and verify no unintended default privileges grant access to PUBLIC, app, or importer.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_default_acl d
    JOIN pg_roles r ON r.oid = d.defaclrole
    WHERE r.rolname = 'quasar_owner'
      AND d.defaclnamespace = 0
      AND d.defaclobjtype = 'f'
  ) THEN
    RAISE EXCEPTION 'Missing global pg_default_acl entry for quasar_owner functions';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    JOIN pg_roles r ON r.oid = d.defaclrole,
    LATERAL aclexplode(d.defaclacl) a
    WHERE r.rolname = 'quasar_owner'
      AND d.defaclnamespace = 0
      AND d.defaclobjtype = 'f'
      AND a.grantee = 0
      AND a.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Global pg_default_acl for quasar_owner still grants EXECUTE to PUBLIC';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    JOIN pg_roles r ON r.oid = d.defaclrole
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    LEFT JOIN pg_roles g ON g.oid = a.grantee
    WHERE r.rolname = 'quasar_owner'
      AND (a.grantee = 0 OR g.rolname IN ('quasar_app','quasar_app_login','quasar_importer','quasar_importer_login'))
  ) THEN
    RAISE EXCEPTION 'Unexpected default ACL grant to PUBLIC/app/importer for quasar_owner';
  END IF;
END $$;

-- 8. Controlled runtime checks (inside a rolled-back transaction):
--    (a) Verify future table, sequence, and function created by `quasar_owner` grant no access to PUBLIC/app/importer.
--    (b) Verify write denials without FK-dependent INSERT errors.
BEGIN;
SET LOCAL ROLE quasar_owner;
CREATE TABLE quasar._verify_default_priv_tbl (id integer);
CREATE SEQUENCE quasar._verify_default_priv_seq;
CREATE FUNCTION quasar._verify_default_priv_fn() RETURNS integer
LANGUAGE sql AS $$ SELECT 1 $$;
DO $$
BEGIN
  IF has_table_privilege('public', 'quasar._verify_default_priv_tbl', 'SELECT')
     OR has_table_privilege('quasar_app_login', 'quasar._verify_default_priv_tbl', 'SELECT')
     OR has_table_privilege('quasar_importer_login', 'quasar._verify_default_priv_tbl', 'SELECT') THEN
    RAISE EXCEPTION 'Newly created quasar_owner table granted unexpected privilege';
  END IF;
  IF has_sequence_privilege('public', 'quasar._verify_default_priv_seq', 'USAGE')
     OR has_sequence_privilege('quasar_app_login', 'quasar._verify_default_priv_seq', 'USAGE')
     OR has_sequence_privilege('quasar_importer_login', 'quasar._verify_default_priv_seq', 'USAGE') THEN
    RAISE EXCEPTION 'Newly created quasar_owner sequence granted unexpected privilege';
  END IF;
  IF has_function_privilege('public', 'quasar._verify_default_priv_fn()', 'EXECUTE')
     OR has_function_privilege('quasar_app_login', 'quasar._verify_default_priv_fn()', 'EXECUTE')
     OR has_function_privilege('quasar_importer_login', 'quasar._verify_default_priv_fn()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Newly created quasar_owner function granted unexpected EXECUTE privilege';
  END IF;
END $$;
SET LOCAL ROLE quasar_app_login;
DO $$
BEGIN
  PERFORM 1 FROM quasar.rooms LIMIT 1;
  BEGIN
    UPDATE quasar.rooms SET name = 'deny' WHERE false;
    RAISE EXCEPTION 'quasar_app_login was permitted to UPDATE rooms';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM quasar.rooms WHERE false;
    RAISE EXCEPTION 'quasar_app_login was permitted to DELETE from rooms';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SET LOCAL ROLE quasar_importer_login;
DO $$
BEGIN
  BEGIN
    UPDATE quasar.rooms SET name = 'deny' WHERE false;
    RAISE EXCEPTION 'quasar_importer_login was permitted to UPDATE rooms';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE quasar.import_runs SET issues = '[]'::jsonb WHERE false;
    RAISE EXCEPTION 'quasar_importer_login was permitted to UPDATE import_runs.issues';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE quasar.import_runs SET document_id = 'deny' WHERE false;
    RAISE EXCEPTION 'quasar_importer_login was permitted to UPDATE import_runs.document_id';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM quasar.import_runs WHERE false;
    RAISE EXCEPTION 'quasar_importer_login was permitted to DELETE from import_runs';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
ROLLBACK;
