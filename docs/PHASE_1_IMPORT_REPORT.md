# Phase 1 campus import continuation

## Status

The user reports that `quasar_dev` contains verified campus data and that the campus import, repeat import, validation, security verification and PostgreSQL rollback checks succeeded in their terminal. Codex did not receive the detailed terminal transcript and has not independently confirmed those live results. No database was contacted in this documentation update.

## Data flow

`prepareCampusBundle` validates the source through the existing mapper, builds rows for the 14 data tables, and records the original JSON bytes and SHA-256. Each source record retains its collection and ordinal. The original file preserves exact JSON, including embedded image data. Both image variants are retained by their byte hashes; no canonical selection is made. Edge endpoints keep source order, and via points retain their ordinal. `via_present` distinguishes missing and empty arrays.

`persistCampus` uses one serializable transaction on a dedicated connection to `quasar_dev`. It inserts missing rows in dependency order, reads them back and compares source-owned fields, and records a completed import run in the same transaction. Existing differences abort the import for reconciliation. Repeating the same import leaves campus rows unchanged and adds a new import-run record. A failed transaction leaves no run record. Serialization failures are returned to the caller; rerun after investigating the failure. A changed source document or building name can require explicit reconciliation rather than overwriting existing rows.

The Prisma client is generated separately under `backend/generated/quasar`. Typed reads explicitly use the `quasar` schema through the application models and adapter configuration. The validation command compares all mapped columns for the imported keys and also issues a schema-qualified raw query. The live connection's `current_schema()` is reported, not assumed.

## Checks performed

- All 13 offline source and importer tests passed, including repeat-import behavior, conflict and failure rollback, and rejection of the wrong database name. Transaction behavior here uses an in-memory query double.
- Dry-run produced 7 floors, 160 rooms, 2 unlocated spaces, 468 nodes, 492 edges, 323 via points, 14 asset variants and 14 distinct assets. The source has 170 nonempty via arrays.
- Prisma 7.10.1 application schema validation and separate client generation completed offline. TypeScript checking of the new client wrapper and validation command passed.
- Codex did not execute PostgreSQL, real transaction rollback, concurrent imports, typed reads or raw queries in its offline checks. The user reports successful live validation and rollback; the detailed transcript was not available.

## Existing database and historical execution

The application migration is under `backend/prisma/application-migrations/`. The importer reads `QUASAR_IMPORTER_DATABASE_URL`; the read-only Prisma validator reads `QUASAR_DEV_DATABASE_URL` and `QUASAR_BUILDING_NAME`. Preserve the existing database. The original initialization and import sequence is historical and should not be rerun against the populated database.

Codex's checks above were offline. The user-reported live outcomes have no accompanying detailed transcript in this review, so exact live counts, commands and rollback assertions are not independently established here.

Any future repeat-import or rollback exercise requires a separately authorized disposable environment. Human review of both floor images and physical route/accessibility validation remain outstanding. No canonical image has been approved.
