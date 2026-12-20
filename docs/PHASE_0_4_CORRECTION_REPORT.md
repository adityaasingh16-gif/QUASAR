# Phase 0.4 Correction Report

**Project:** QUASAR5-Campus-Wayfinding-Project  
**Scope:** Targeted documentation and SQL-contract correction for the blockers in `ANTIGRAVITY_PHASE_0_3_REVIEW.md`.  
**Status:** Documentation updates and a disposable PostgreSQL contract artifact are prepared for independent review. This report does not approve Phase 1 and does not claim that SQL or runtime behavior passed.

## Executive summary

Phase 0.4 documentation now specifies the missing outbox privilege boundary, database-enforced mutation path, Prisma 7 toolchain, core/event/QR relationships, event-manager ownership, lifecycle timing, and auditable floor-image approval. Cross-document addenda were added to the database design, backend architecture, migration plan, route update/engine design, API contract, security plan, feature matrix, tests, historical backend/route audit notes, and the existing `INTEGRATION_PLAN.md`. The disposable SQL artifact is `sql/phase_0_4_schema_contract.sql`.

A recoverable checkpoint was established before edits. A complete backup is at `D:\Gaurav\HACKATHON 2026-2027\quasar 5.0\QUASAR5-Campus-Wayfinding-Project_phase0_4_backup_20261218.zip`. The project-local Git baseline commit is `dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47` (`main`). The sibling ZIP was inspected and was not treated as a current backup. A root `.gitignore` was added while preserving `frontend/.gitignore`; staged paths were checked for secrets and generated artifacts before the baseline commit. Correction changes are intentionally not committed, so the historical baseline remains reviewable.

**Phase 1 readiness remains NOT READY.** `psql`, a PostgreSQL 16 server and Docker were unavailable, so the SQL contract could not be applied, parsed by PostgreSQL, or exercised with role-level tests. User acceptance explicitly requires Phase 1 to remain blocked if SQL execution validation is unavailable. Human floor-image reviews also remain pending; canonical selections must remain NULL.

## Original Phase 0.3 findings

### C-01 — Outbox security and domain write enforcement

**Severity:** Critical. **Design correction:** Addressed. **SQL/runtime verification:** Not run; blocks Phase 1 acceptance.

The database and backend documents now revoke direct application DML on domain, revision, audit, counter and outbox tables. Only named mutation procedures are executable by the application role. The representative `set_room_availability` procedure demonstrates optimistic version checking and performs the room update, revision increment, audit insert and outbox append in one outer transaction. A shared `record_mutation` helper avoids duplicating audit/revision/outbox logic across domain procedures. The separate `append_outbox_batch(jsonb)` function is owned by `quasar_q04_outbox_owner` (`NOLOGIN`), is `SECURITY DEFINER`, fixes `search_path`, schema-qualifies protected tables, validates bounded event batches/current revisions, locks the singleton state row, checks overflow, allocates contiguous explicit IDs, inserts rows and sends a transactional NOTIFY. PUBLIC and the app role are denied execution; only the mutation owner may execute it. Function errors propagate so the enclosing transaction rolls all related writes back.

This serializes event-producing writes only. The expected administrator/event/facility mutation rate is low; reads, route calculations and searches do not take the lock. The design is proportionate unless future measurements show material write contention.

`TESTING_PLAN.md` §2.3 no longer asks the application role to insert outbox rows. It now calls the actual domain mutation procedure and specifies commit/rollback, concurrent-writer, multi-event, direct-write denial, PUBLIC execution, NOLOGIN owner and object-shadowing checks.

The SQL artifact is a contract specimen, not the complete production procedure inventory. It does not replace PostgreSQL execution. Before implementation acceptance, every mutating API operation must map to a stored procedure with the same boundary and be tested using the actual app database principal. No TypeScript helper is treated as a permission boundary.

### C-02 — Unsupported and unpinned Prisma proposal

**Severity:** Critical. **Design correction:** Addressed. **Package installation:** Not performed.

The former Prisma v6 proposal is replaced in current architecture docs by exact documentation pins: `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, and `pg@8.23.1`. Official Prisma documentation and npm package version listings were checked; PostgreSQL 16 is supported by Prisma ORM 7. The observed Node runtime is `v24.22.0`, meeting the selected Node 24 baseline. Prisma 7’s driver-adapter/config requirements, custom raw-SQL ownership, introspection limitations, and drift checks are documented. Prisma 8 RC is not selected. No package was installed and no manifest or lockfile was modified. Recheck exact registry availability/provenance at Phase 1 dependency installation.

References: [Prisma supported databases](https://www.prisma.io/docs/orm/v7/reference/supported-databases), [Prisma system requirements](https://www.prisma.io/docs/orm/v7/reference/system-requirements), [Prisma 7 config](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference), [Prisma introspection](https://www.prisma.io/docs/orm/v7/prisma-schema/introspection), and [unsupported database features](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features). Package versions: [prisma](https://www.npmjs.com/package/prisma?activeTab=versions), [@prisma/client](https://www.npmjs.com/package/%40prisma/client?activeTab=versions), [@prisma/adapter-pg](https://www.npmjs.com/package/%40prisma/adapter-pg?activeTab=versions), [pg](https://www.npmjs.com/package/pg?activeTab=versions).

### C-03 — Incomplete or invalid PostgreSQL relationships

**Severity:** Critical. **Design correction:** Addressed in the contract specification. **PostgreSQL 16 execution:** Not run; blocks Phase 1 acceptance.

The new SQL artifact defines `quasar_is_finite_float8`, the generated constant `entrance_kind` and composite QR FK, explicit event endpoint columns/generated endpoint keys, expression-based reverse-edge indexes, deferred event venue/node FKs and reciprocal constraint triggers, typed condition-to-core/node FKs and CHECKs, and building/floor/core landing relationships. Event overlay edges are same-floor only; permanent graph edges own all vertical transitions. Vertical edge trigger logic checks both endpoints share the same typed core. Nullable composite-FK behavior is explicit in the design: under `MATCH SIMPLE`, a NULL component skips the FK, and target-type CHECKs require fields for the selected target branch.

`floor_asset_reviews` and approved `floor_asset_selections` now bind selected variant and review to the same floor; the review requires both source hashes and visual/alignment results. Source review evidence remains append-only. The SQL specimen does not prove PostgreSQL syntax or all production relationship semantics until applied and tested. Review particular attention to PostgreSQL-generated-column/index/FK syntax and the deferred-trigger cases before Phase 1 approval.

### C-04 — Event-manager ownership and nested resource authorization

**Severity:** Critical. **Design correction:** Addressed at the architecture/API level; stored procedure coverage remains an implementation gate.

`events.created_by` and `owner_admin_id` distinguish creator/current owner. `event_manager_assignments` records active and revoked assignments. Initial assignment is bootstrapped by a super-admin; an event creator can own a new event; owners can manage additional assignments; only super-admin can reassign ownership. A shared authorization service resolves event identity from the stored target row, then requires active owner, active assignment or super-admin. It applies to event, venue, event graph, conditions, event QR and event announcement resources. Cross-event/unassigned nested IDs return 404. API actor identity comes from the authenticated session, not request content. API, security and feature documents align the scope; negative tests are specified. Implement each endpoint through an operation procedure and prove cross-event isolation before enabling it.

### I-01 — Typed conditions and lifecycle worker timing

**Severity:** Important. **Design correction:** Addressed at the specification level; runtime not implemented.

Lift outage requires a lift core; stair closure requires a stair/external-stair core; ramp closure requires a ramp-entrance node. The query-time predicate remains authoritative and excludes cancelled/expired records regardless of worker lag. The lifecycle worker polls every second, takes bounded batches with row locking/`SKIP LOCKED`, and updates lifecycle state, revisions, audit and outbox atomically and idempotently. Under healthy operation without backlog, the target boundary-to-notification delay is at most two seconds. Worker/database outage or backlog has no finite delay guarantee and must be alerted/recovered in bounded batches. Clients revalidate at known start/end boundaries. These are design targets, not measured runtime guarantees.

### I-02 — Outbox test path contradicted grants

**Severity:** Important. **Design correction:** Addressed in `TESTING_PLAN.md` §2.3. The test now uses the approved domain mutation function; no live test was run.

### I-03 — Floor image approval lacked evidence

**Severity:** Minor and non-blocking only while canonical pointers are unset. **Design correction:** Addressed; human review remains pending.

Both original image variants remain preserved for all seven floors. No choice is inferred from file size. The review record includes floor, selected variant, both original SHA-256 values, reviewer identity, timestamp, visual comparison, registration-corner alignment, decision, rationale and evidence reference. A canonical selection must match an approved review and variant for the same floor. All seven selections remain unset until actual human approval. The import must reject unsupported selection.

### I-04 — Machine-specific historical links

**Severity:** Minor, non-blocking. **Disposition:** Deferred.

`PHASE_0_1_CORRECTION_REPORT.md` is historical and was not altered, consistent with preserving historical reviews/reports. This portability cleanup is not needed for Phase 1 safety.

## Cross-document changes

- `DATABASE_DESIGN.md`: SQL/security/write boundary, Prisma 7, event ownership, lifecycle and asset approval addenda.
- `BACKEND_ARCHITECTURE.md`: database-enforced mutation procedure boundary and toolchain.
- `DATA_MIGRATION_PLAN.md`: preserve both image variants, source IDs/statuses and require approval before canonical selection.
- `ROUTE_UPDATE_DESIGN.md` and `ROUTE_ENGINE_DESIGN.md`: lifecycle timing, query-time effectiveness and permanent vertical route policy.
- `API_CONTRACT.md`, `SECURITY_PLAN.md`, `FEATURE_INTEGRATION_MATRIX.md`: owner/assignment scoping and default-deny nested-resource rules.
- `TESTING_PLAN.md`: actual mutation path tests; no direct app outbox writes.
- `BACKEND_AUDIT.md` and `ROUTE_GRAPH_AUDIT.md`: historical status notes; no implementation claims.
- Existing `INTEGRATION_PLAN.md`: authoritative Phase 0–8 gate map added; no duplicate roadmap created.
- `docs/sql/phase_0_4_schema_contract.sql`: disposable SQL specimen; not a production migration.

Historical Codex and Antigravity reviews were not modified.

## Checkpoint and validation evidence

- Backup: `D:\Gaurav\HACKATHON 2026-2027\quasar 5.0\QUASAR5-Campus-Wayfinding-Project_phase0_4_backup_20261218.zip`; archive opened/read and listed (12,505 entries; 73,360,191 bytes).
- Sibling ZIP: inspected, older and missing current review documents; not relied on as current backup.
- Baseline commit: `dc8a6acb805b6d5084d1eafb39e54ffc9baf8c47` on `main`; repository was clean at checkpoint. No remote was added.
- `.gitignore`: existing frontend rules preserved; root exclusions added for secrets, dependencies, local DBs and generated output; source data, images, code and docs were not excluded.
- Staged file list: reviewed; `.env.example` contained placeholders only. No actual secret or local database file was found in the staged set.
- SQL validation: **NOT RUN**. `psql`, PostgreSQL 16 and Docker were unavailable. No SQL was applied and no test passed.
- Dependencies: **NOT INSTALLED**. Package manifests and lockfiles were not changed.
- Source/data/images: unchanged by this correction pass.

## Remaining blockers and exact Phase 1 conditions

1. Apply `docs/sql/phase_0_4_schema_contract.sql` and the complete production DDL on a fresh isolated PostgreSQL 16 instance with stop-on-error. Resolve every syntax/constraint/permission failure; compare the result to Prisma 7 introspection/drift output.
2. Run positive and negative tests under the actual app role: successful procedure transaction, rollback, two concurrent writers, multi-event contiguous allocation, direct DML/append denial, PUBLIC denial, owner NOLOGIN, safe search path/object-shadowing, and stale-version conflict. No runtime behavior is approved without these results.
3. Complete and test a named mutation procedure for every event-producing API write. Prove revision, audit and outbox cannot be bypassed. Add tests for owner/assignment, nested cross-event IDs, inactive assignment, reassignment and super-admin override.
4. Run lifecycle worker concurrency/idempotency and boundary/revision/outbox/SSE tests. Verify the stated two-second target under a controlled healthy test; retain outage/backlog qualification.
5. Keep all seven canonical floor selections NULL until each human review record has actual comparison and registration evidence.

**Final readiness:** **NOT READY FOR PHASE 1 implementation/acceptance yet.** The Phase 0.4 design corrections are ready for independent review, but the missing PostgreSQL 16 execution evidence is an explicit blocker under the task’s acceptance rule. No Phase 1 work was started.

**READY FOR INDEPENDENT PHASE 0.4 REVIEW**
