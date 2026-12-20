# Phase 1 validation report

## Completed offline checks

`node backend/scripts/inspect-campus.mjs` completed successfully. The source contains 7 floors, 160 rooms, 468 nodes, 492 edges, 2 unlocated spaces and 170 edges with nonempty `via` arrays. Room statuses total 103 cross-checked, 47 drawing-only and 10 conflict.

All 14 image hashes match those recorded in `docs/DATA_MIGRATION_PLAN.md`. Image dimensions and hashes are recorded in `docs/PHASE_1_FLOOR_ASSET_MANIFEST.json`. Human visual review remains pending for every floor.

`node --test backend/test/campus-data.test.mjs` passed the offline tests for inventory, mapping, duplicate and missing endpoints, image variants and preview references. A separate source check found no destination-floor mismatches, unknown vertical core references, cross-floor horizontal edges or invalid vertical connections.

## Pending database evidence

No database command was executed during this session. The existing validation schema and Prisma configuration remain untouched. The separate development schema, persisted import, repeat-import and rollback evidence, and Prisma validation for `quasar` remain outstanding.

**Phase gate** IN PROGRESS. Offline checks cannot establish database behavior or Phase 1 completion.

## Persistent importer continuation

The offline source and importer suite passed 13/13 tests. The importer transaction tests use an in-memory query double. Prisma application validation, separate client generation and TypeScript checks completed offline. See `PHASE_1_IMPORT_REPORT.md` for the dry-run inventory and pending live checks. No database was contacted.

## Database foundation continuation

The offline suite now passes 7 tests. Added coverage for all source `via` arrays, malformed geometry and ambiguous edge keys. The source contains 492 distinct derived edge keys. There are 170 nonempty arrays, 292 empty arrays and 30 edges without `via`.

Prisma 7.10.1 validated `prisma/application.prisma` using the separate application configuration. An offline `migrate diff --from-empty --to-schema ... --script` produced 15 tables. A static comparison found the same table and column names and the same 27 foreign-key column/target pairs in the draft migration. This comparison does not verify PostgreSQL execution, CHECK expressions, index behavior or live schema drift.

No migration was applied and no database was contacted. The application configuration uses a placeholder URL for offline validation. Live typed queries, raw SQL search path behavior, import and rollback remain untested. The requested database role configuration remains incomplete, so the migration is not ready for deployment.
