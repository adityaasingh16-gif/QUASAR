# Phase 1 open issues

## Database status

The user reports that `quasar_dev` contains verified campus data and that the campus import, repeat import, validation, security verification and PostgreSQL rollback checks succeeded in their terminal. The detailed terminal transcript was not available to Codex for independent confirmation. Preserve the existing database and do not repeat initialization or import as part of routine review.

The application migration is under `backend/prisma/application-migrations/`. Earlier initialization instructions describe the original setup process.

## Remaining import work

- The persistent importer is prepared. The user reports successful repeat-import and rollback checks. Codex's offline tests use a query double and do not independently establish PostgreSQL behavior. Reconcile source changes separately.
- Retain the approved building name and existing internal IDs when reconciling future source changes.
- Retain the terminal evidence for the application connection's schema, qualified raw SQL and typed queries. Codex did not independently verify the existing validation connection.
- Review both image variants for each floor with a human reviewer. All seven canonical selections remain unset.
- Physical route and accessibility verification remains outstanding. Graph checks establish source consistency only.

**Phase gate** Database import and verification reported successful by the user. Independent live confirmation remains outstanding. See `PHASE_1_DATABASE_SECURITY.md` and `PHASE_1_IMPORT_REPORT.md`.
