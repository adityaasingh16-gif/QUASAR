# Phase 1 database foundation

## Data schema

The draft migration is `backend/prisma/application-migrations/202612180001_campus_baseline/migration.sql` (separated from the validation `backend/prisma/migrations/` directory). It defines 15 campus and provenance tables under `quasar`. See `PHASE_1_SCHEMA_MAPPING.md` for source fields and `PHASE_1_OFFLINE_IMPORT_REVIEW.md` for the source review.

The migration uses text source IDs, integer floor levels and ordinals, double precision coordinates and distances, JSONB for nested drawing geometry, and bytea for original files. Source documents retain exact bytes. Source records retain collection and ordinal. Composite foreign keys connect rooms and nodes to the same building and floor and bind vertical edges to the same core. An expression index rejects reversed duplicate edges. Ordered via points have an edge/ordinal primary key. The SQL contains checks and an expression index that Prisma does not fully represent.

The source has one campus and no separate building identifier. The proposed internal identifiers are `campus` and `campus-building`. The `MS` core is non-routable. A routable source core denotes graph participation and does not certify physical access. No canonical image selection is stored. Future event, condition, route publication and image approval workflows require their own reviewed schema additions.

## Prisma

`backend/prisma/application.prisma` and `backend/prisma.application.config.ts` target `quasar` and use `prisma/application-migrations`. The generated client output (`backend/generated/quasar`) is separate from the validation client. The application configuration reads `QUASAR_DEV_DATABASE_URL` from the process environment. The existing `prisma7.config.ts`, `schema.prisma`, `prisma/migrations/`, and generated validation client are unchanged.

Use the `schema=quasar` connection parameter for the application database. Prisma models explicitly map to `quasar`. Raw SQL should use qualified table names such as `quasar.rooms`. The connection's `current_schema()` value depends on its search path and must be checked on the actual application connection. This was not tested against a live database.

## Checks and limits

Prisma 7.10.1 validated the application schema offline. An offline `migrate diff --from-empty` produced 15 tables with the same column names as the draft migration. This comparison does not establish SQL execution, constraint equivalence or live database drift. The user reports successful live validation; Codex has not independently checked PostgreSQL execution or introspection.

The user reports successful campus import, repeat import, validation, security verification and PostgreSQL rollback checks. The detailed terminal transcript was not available to Codex. This documentation update did not contact or change the database.

## Historical initialization sequence

The sequence below records the original setup plan. The user reports that `quasar_dev` already contains verified campus data. Do not rerun initialization, migrations or imports against it as part of routine review.

Follow the single authoritative execution sequence in `docs/PHASE_1_DATABASE_SECURITY.md` §2: as `-U postgres`, create roles (`01_roles.sql`), create `quasar_dev` owned by `quasar_owner` (`createdb -U postgres -O quasar_owner`), and apply `02_database_access.sql` (without redundant `ALTER DATABASE OWNER`). Then, as `quasar_migrator_login` with `PGOPTIONS="-c role=quasar_owner"` in `psql`, run `03_schema_access.sql`, `05_default_privileges.sql`, `application-migrations/202612180001_campus_baseline/migration.sql`, and `04_table_access.sql` (`--single-transaction -v ON_ERROR_STOP=1`). Verify Prisma CLI's `session_user`, `current_user`, and `current_schema()` via an executable `DO` assertion (`prisma db execute`), reconcile history with `prisma migrate resolve --applied 202612180001_campus_baseline --config .\prisma.application.config.ts`, run a separate `DO` ownership assertion for `quasar._prisma_migrations`, generate the client, and execute `06_verify_access.sql` as a PostgreSQL superuser (`-U postgres`). Do not run these commands against `quasar_phase04_validation`.
