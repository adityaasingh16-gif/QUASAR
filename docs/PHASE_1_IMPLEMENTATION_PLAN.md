# Phase 1 repository inspection and execution plan

## Current status

The user reports successful campus import, repeat import, validation, security verification and PostgreSQL rollback checks in their terminal. Codex has not independently confirmed those live results. Preserve the populated `quasar_dev` database and avoid rerunning initialization or import. Physical route accuracy and human floor-image approval remain outstanding. Canonical selections remain unset.

## Historical inspection and plan

The following sections record the original planning state. Their proposed commands and outstanding tasks are historical. The application migration is under `backend/prisma/application-migrations/`.

## Current state

The product identity is **VPPCOE&VA — QUASAR5-Campus-Wayfinding**. The existing directory retains its original name. The React/Vite/Three.js frontend and its Rollup WebAssembly override are present. No frontend changes are planned for Phase 1.

The repository is on `main` at `dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47`. Existing uncommitted architecture documents, SQL contract, review reports and the untracked `backend/` directory predate this session. They must be preserved. No commit or staging is planned.

The backend has Node package configuration, a Prisma 7.10.1 client schema mapped to `quasar_q04`, `prisma7.config.ts`, a generated client, and a connection smoke script. This is the validation setup. The configuration reads `DATABASE_URL`; its value was not inspected. No database connection was made. The existence and contents of `quasar_phase04_validation` have not been independently checked in this session.

The attached master prompt approves Phase 1 with restrictions and describes prior PostgreSQL 16.16 execution. The local Phase 0.4.3 report records an earlier failed execution. The current review evidence is therefore incomplete in this checkout. The existing schema is a validation specimen and does not contain the complete campus source model.

## Source inventory

`frontend/src/vppAtlas/campus.json` contains 7 floors, 160 rooms, 468 nodes, 492 edges, 2 unlocated spaces and 170 nonempty `via` arrays. Room statuses are 103 cross-checked, 47 drawing-only and 10 conflict. Edges have no source ID field. Derive a stable key from kind and the sorted endpoint IDs while preserving the original endpoint order and geometry.

All seven embedded JPEGs and seven separate overlays were read and hashed. Their dimensions and hashes match the manifest in `docs/DATA_MIGRATION_PLAN.md`. Neither version is selected for any floor. Visual comparison and alignment approval remain human decisions.

## Planned work

1. Add `backend/src/import/campus-data.mjs` for offline source validation and lossless mapping. Add `backend/scripts/inspect-campus.mjs` for an inspectable dry run and image manifest, plus focused tests in `backend/test/campus-data.test.mjs`. This step does not connect to a database.
2. For database import, a separate `quasar_dev` database and `quasar` schema are intended. Proposed files were `backend/prisma/application-migrations/<version>_campus_baseline/migration.sql`, a separate application Prisma schema/config, and `backend/src/import/persist-campus.mjs`. The data objects include campuses, buildings, floors, rooms, unlocated spaces, vertical cores and landings, navigation nodes and edges, media assets and floor variants, and import provenance. Keep the validation configuration and generated client intact until the separate application setup is verified.
3. Add focused import integration tests and `docs/PHASE_1_SCHEMA_MAPPING.md`, `docs/PHASE_1_IMPORT_REPORT.md`, `docs/PHASE_1_VALIDATION_REPORT.md` and `docs/PHASE_1_OPEN_ISSUES.md` as evidence becomes available. Record actual database identity, counts, repeat import, rollback and Prisma validation results before declaring the phase ready.

## Gate

Phase 1 is in progress. The offline checks cannot establish database behavior. The validation database and schema remain untouched by this inspection. No Phase 2 work or frontend edits are planned.

## Database foundation continuation

The draft campus migration and separate application Prisma configuration now exist. See `PHASE_1_DATABASE_FOUNDATION.md` and `PHASE_1_OPEN_ISSUES.md` for the checks and remaining work. The migration has not been applied and the requested role configuration is incomplete. The migration review gate remains blocked.
