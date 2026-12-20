# QUASAR 5.0 — Phase 1 Database Security Architecture (Revision 4)

**Target Environment:** Database `quasar_dev`, schema `quasar`  
**Untouched Validation Environment:** Database `quasar_phase04_validation`, schema `quasar_q04`, roles `quasar_q04_*`, `prisma7.config.ts`, `prisma/schema.prisma`, `prisma/migrations/`  
**Application Migration Directory:** `backend/prisma/application-migrations/` (`backend/prisma.application.config.ts`)  
**Execution Status:** SQL security scripts revised under `backend/database/security/`; **not yet executed** against PostgreSQL 16.

---

## 1. Least-Privilege Role Design & Membership

`01_roles.sql` checks all six target role names in `pg_roles` **before** creating any role and fails closed with an exception if any target role already exists. It never alters or reuses existing roles or validation roles (`quasar_q04_*`).

| Role | Login | Cluster Privileges | Membership & Options (PostgreSQL 16) | Purpose |
|---|---|---|---|---|
| `quasar_owner` | `NOLOGIN` | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS` | — | Object owner of `quasar_dev`, `quasar` schema, tables, and indexes |
| `quasar_migrator_login` | `LOGIN` | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT` | Member of `quasar_owner` (`WITH INHERIT FALSE, SET TRUE, ADMIN FALSE`) | Dedicated migration login; must explicitly run `SET ROLE quasar_owner` before DDL |
| `quasar_importer` | `NOLOGIN` | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS` | — | Group role holding exact importer `SELECT`/`INSERT` (+ `import_runs` column `SELECT`/`INSERT`/`UPDATE`) |
| `quasar_importer_login` | `LOGIN` | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT` | Member of `quasar_importer` (`WITH INHERIT TRUE, SET FALSE, ADMIN FALSE`) | Temporary importer login for `import-campus.mjs --apply` |
| `quasar_app` | `NOLOGIN` | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS` | — | Phase 1 read-only application group role |
| `quasar_app_login` | `LOGIN` | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT` | Member of `quasar_app` (`WITH INHERIT TRUE, SET FALSE, ADMIN FALSE`) | Normal runtime application login; cannot inherit owner or migration roles |

---

## 2. Selected Migration Execution Strategy & Prisma Reconciliation

**Selected Strategy:** **Manual reviewed SQL execution via `psql --single-transaction -v ON_ERROR_STOP=1` under explicit `SET ROLE quasar_owner;`**, followed by Prisma migration-history reconciliation (`prisma migrate resolve --applied`) once the Prisma CLI session role is verified.

### Prisma 7.10.1 Session-Role Behavior (Unresolved Runtime Verification Item)
- `PGOPTIONS` is a `libpq` environment variable (honored by `psql`). Static inspection of `prisma@7.10.1` (`backend/node_modules/prisma/build/index.js`) and `pg@8.23.1` (`backend/node_modules/pg/lib/*.js`) confirms **neither** reads `PGOPTIONS`.
- Because `quasar_migrator_login` has `INHERIT FALSE`, a Prisma CLI connection that does not assume `quasar_owner` will either fail with `permission denied for schema quasar` or fail to create `quasar._prisma_migrations` owned by `quasar_owner`.
- **Verification Required Before `migrate resolve`:** Verify the actual Prisma CLI session identity on `quasar_dev` using an executable `DO` assertion via `prisma db execute --stdin --config .\prisma.application.config.ts` (raising exceptions on mismatch instead of printing `SELECT` output):
  ```sql
  DO $$
  BEGIN
    IF session_user <> 'quasar_migrator_login' THEN
      RAISE EXCEPTION 'Expected session_user quasar_migrator_login, got %', session_user;
    END IF;
    IF current_user <> 'quasar_owner' THEN
      RAISE EXCEPTION 'Expected current_user quasar_owner, got %', current_user;
    END IF;
    IF current_schema() IS DISTINCT FROM 'quasar' THEN
      RAISE EXCEPTION 'Expected current_schema() quasar, got %', current_schema();
    END IF;
  END $$;
  ```
- After `migrate resolve`, run a separate ownership assertion for `quasar._prisma_migrations`:
  ```sql
  DO $$
  DECLARE
    v_owner text;
  BEGIN
    SELECT tableowner INTO v_owner
    FROM pg_tables
    WHERE schemaname = 'quasar' AND tablename = '_prisma_migrations';
    IF v_owner IS DISTINCT FROM 'quasar_owner' THEN
      RAISE EXCEPTION 'Expected quasar._prisma_migrations owner quasar_owner, got %', v_owner;
    END IF;
  END $$;
  ```
- If Prisma's connection does not assume `quasar_owner` via connection string options, configure `ALTER ROLE quasar_migrator_login IN DATABASE quasar_dev SET role = 'quasar_owner';` (so PostgreSQL itself sets `current_user = 'quasar_owner'` on every `quasar_migrator_login` connection to `quasar_dev`) and re-run both assertions.

### Exact Initialization Sequence
1. As cluster admin (`-U postgres`, connected to maintenance DB `postgres`):
   ```powershell
   psql -U postgres -h localhost -p 5432 -d postgres -v ON_ERROR_STOP=1 --single-transaction -f backend/database/security/01_roles.sql
   # Set passwords out-of-band (never commit or print passwords):
   # \password quasar_migrator_login
   # \password quasar_importer_login
   # \password quasar_app_login
   createdb -U postgres -h localhost -p 5432 -O quasar_owner -E UTF8 -T template0 quasar_dev
   psql -U postgres -h localhost -p 5432 -d postgres -v ON_ERROR_STOP=1 --single-transaction -f backend/database/security/02_database_access.sql
   ```
2. Connected to `quasar_dev` as `quasar_migrator_login` via `psql` (`PGOPTIONS` works for `libpq`/`psql`):
   ```powershell
   $env:PGOPTIONS = "-c role=quasar_owner"
   psql -h localhost -p 5432 -U quasar_migrator_login -d quasar_dev -v ON_ERROR_STOP=1 --single-transaction -f backend/database/security/03_schema_access.sql
   psql -h localhost -p 5432 -U quasar_migrator_login -d quasar_dev -v ON_ERROR_STOP=1 --single-transaction -f backend/database/security/05_default_privileges.sql
   psql -h localhost -p 5432 -U quasar_migrator_login -d quasar_dev -v ON_ERROR_STOP=1 --single-transaction -f backend/prisma/application-migrations/202612180001_campus_baseline/migration.sql
   psql -h localhost -p 5432 -U quasar_migrator_login -d quasar_dev -v ON_ERROR_STOP=1 --single-transaction -f backend/database/security/04_table_access.sql
   Remove-Item Env:PGOPTIONS
   ```
3. Verify Prisma CLI session role with `DO` assertions, reconcile history, assert `quasar._prisma_migrations` ownership, and generate client (`QUASAR_DEV_DATABASE_URL` configured for `quasar_migrator_login` with `schema=quasar`):
   ```powershell
   Set-Location backend
   "DO `$`$ BEGIN IF session_user <> 'quasar_migrator_login' THEN RAISE EXCEPTION 'Expected session_user quasar_migrator_login, got %', session_user; END IF; IF current_user <> 'quasar_owner' THEN RAISE EXCEPTION 'Expected current_user quasar_owner, got %', current_user; END IF; IF current_schema() IS DISTINCT FROM 'quasar' THEN RAISE EXCEPTION 'Expected current_schema() quasar, got %', current_schema(); END IF; END `$`$;" | node .\node_modules\prisma\build\index.js db execute --stdin --config .\prisma.application.config.ts
   node .\node_modules\prisma\build\index.js validate --config .\prisma.application.config.ts
   node .\node_modules\prisma\build\index.js migrate resolve --applied 202612180001_campus_baseline --config .\prisma.application.config.ts
   node .\node_modules\prisma\build\index.js migrate status --config .\prisma.application.config.ts
   "DO `$`$ DECLARE v_owner text; BEGIN SELECT tableowner INTO v_owner FROM pg_tables WHERE schemaname = 'quasar' AND tablename = '_prisma_migrations'; IF v_owner IS DISTINCT FROM 'quasar_owner' THEN RAISE EXCEPTION 'Expected quasar._prisma_migrations owner quasar_owner, got %', v_owner; END IF; END `$`$;" | node .\node_modules\prisma\build\index.js db execute --stdin --config .\prisma.application.config.ts
   node .\node_modules\prisma\build\index.js generate --config .\prisma.application.config.ts
   ```
4. Verify database security (must be executed as PostgreSQL superuser `-U postgres` because controlled tests switch to `quasar_owner`, `quasar_app_login`, and `quasar_importer_login`):
   ```powershell
   psql -U postgres -h localhost -p 5432 -d quasar_dev -v ON_ERROR_STOP=1 -f backend/database/security/06_verify_access.sql
   ```

---

## 3. Derived Permission Matrix (`persist-campus.mjs` & `quasar_app`)

| Object(s) in `quasar` | `quasar_owner` | `quasar_importer` | `quasar_app` | `PUBLIC` |
|---|---|---|---|---|
| Database `quasar_dev` | `ALL` (Owner) | `CONNECT` | `CONNECT` | None |
| Schema `quasar` | `ALL` (Owner) | `USAGE` | `USAGE` | None |
| 14 Campus Data Tables | Owner | `SELECT`, `INSERT` (no `UPDATE`/`DELETE`/`TRUNCATE`) | `SELECT` only | None |
| `quasar.import_runs` | Owner | `SELECT (id)`, `INSERT (document_id, status)`, `UPDATE (status, finished_at, counts)` (no table-wide `SELECT`/`INSERT`/`UPDATE`, no `UPDATE` on `issues`/`id`/`document_id`/`started_at`, no `DELETE`/`TRUNCATE`) | `SELECT` only | None |
| Global Default Privileges (`FOR ROLE quasar_owner`) | Owner | — | — | `EXECUTE` on `FUNCTIONS` revoked |
| Schema Default Privileges (`FOR ROLE quasar_owner IN SCHEMA quasar`) | Owner | Revoked (`TABLES`, `SEQUENCES`, `FUNCTIONS`) | Revoked (`TABLES`, `SEQUENCES`, `FUNCTIONS`) | Revoked (`TABLES`, `SEQUENCES`, `FUNCTIONS`) |

---

## 4. Verification Status

- **Prepared (`backend/database/security/06_verify_access.sql`):** Verifies target DB/schema, all six role flags, exact membership options, absence of indirect owner/migrator membership, inherited DB `CONNECT` & schema `USAGE`/`CREATE`, ownership of schema and all 15 tables, zero `PUBLIC` privileges (using lowercase `'public'` in privilege inquiry functions), catalog privilege matrix across all 15 tables, exact column-level `SELECT (id)`, `INSERT (document_id, status)`, and `UPDATE (status, finished_at, counts)` on `import_runs` (with no table-wide grants), **global** `pg_default_acl` (`defaclnamespace = 0`, no `PUBLIC` `EXECUTE` on `FUNCTIONS`), no unintended default ACL grants to `PUBLIC`/app/importer, rolled-back temporary table/sequence/function tests under `quasar_owner`, and rolled-back `WHERE false` operation denials.
- **Executed:** **NOT EXECUTED** (offline/static revision only; no database was created, connected to, or modified).
