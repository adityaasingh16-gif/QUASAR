-- QUASAR 5.0 — Phase 1 Database Security: 05_default_privileges.sql (Revision 4)
-- Execute connected to `quasar_dev` as `quasar_owner` (via `SET ROLE quasar_owner` as `quasar_migrator_login`).
-- PostgreSQL default privileges apply ONLY to objects created by the specific `FOR ROLE` creator.
-- Under the selected migration strategy, ALL application objects are created under `SET ROLE quasar_owner;`.

-- 1. Global default privilege revocation (MUST NOT include `IN SCHEMA quasar`):
--    PostgreSQL grants `EXECUTE` to `PUBLIC` on all newly created functions globally by default.
--    A schema-scoped `IN SCHEMA` REVOKE alone does not remove this global default `PUBLIC` grant.
ALTER DEFAULT PRIVILEGES FOR ROLE quasar_owner
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- 2. Schema-specific default privileges in `quasar` for `quasar_owner`:
--    Neither PUBLIC, `quasar_app`, nor `quasar_importer` automatically receives any privilege
--    on future tables, sequences, or functions created by `quasar_owner` in `quasar`.
ALTER DEFAULT PRIVILEGES FOR ROLE quasar_owner IN SCHEMA quasar
  REVOKE ALL ON TABLES FROM PUBLIC, quasar_app, quasar_importer;

ALTER DEFAULT PRIVILEGES FOR ROLE quasar_owner IN SCHEMA quasar
  REVOKE ALL ON SEQUENCES FROM PUBLIC, quasar_app, quasar_importer;

ALTER DEFAULT PRIVILEGES FOR ROLE quasar_owner IN SCHEMA quasar
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, quasar_app, quasar_importer;
