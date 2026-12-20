# QUASAR 5.0 — Phase 0.3 Architecture Corrections

**Scope:** Targeted documentation correction based on the critical findings in `CODEX_PHASE_0_2_REVIEW.md`. This report supersedes the Phase 0.2 correction report where their claims conflict. No database, migration, dependency, application source, `campus.json`, or image asset was created or changed. No tests were executed; runtime behavior is not represented as implemented.

## Correction register

| Phase 0.2 finding | Phase 0.3 correction | Status and remaining verification |
|---|---|---|
| Numeric sequence IDs plus `xid8`/snapshot xmin can skip committed events. | Replaced with one seeded `outbox_state` row, explicit `BIGINT` event IDs, a transactional allocation function, contiguous range allocation under a row lock held through commit/rollback, atomic domain/revision/audit/outbox writes, and notify-as-wakeup only. Defined snapshot-consistent replay, retention boundary, reset response, retry/isolation behavior, and accepted low-volume serialization trade-off. | **Corrected in design.** Must implement every event path through the shared helper and run the concurrency/rollback tests before claiming runtime safety. |
| Multi-instance SSE startup/restart and replay recovery were underspecified. | Each process independently LISTENs, then loads an initial cache/cursor snapshot and drains durable events; polling recovers missed notifications, replay uses `Last-Event-ID`, duplicates are suppressed, and retention expiration requests snapshot reset. | **Corrected in design.** Listener race, restart, multi-instance fanout, slow-client and replay tests remain unrun. |
| Condition/event lifecycle status and time predicates conflicted. | Specified status-aware query-time effectiveness, exact table fields and time windows, cancellation terminality, event-end behavior, and idempotent bounded `SKIP LOCKED` worker transitions that update revisions/audit/outbox transactionally. | **Corrected in design.** Worker concurrency, exact expiry boundaries and notification delay require implementation tests. |
| Event graph endpoint ownership, venue reciprocity, floors and reverse-edge uniqueness were incomplete. | Database design now specifies event-scoped composite keys/FKs, typed nullable endpoint columns with matching FK paths, same-floor event connectors, permanent-node attachments, exact endpoint-kind checks, reciprocal venue/node deferred constraint triggers, typed generated keys, and a raw unique expression index. Cross-floor travel uses only the permanent graph. | **Corrected in design.** Migration must implement the specified raw PostgreSQL 16 constraints/triggers and execute positive/negative integrity tests; no migration was compiled or run in Phase 0.3. |
| Session HMAC key rotation did not identify which key hashes each session. | Added `token_key_id`, `(token_key_id,token_hash)` uniqueness, dual current/previous-key lookup, current-key issuance, old-key session rotation/revocation, explicit retirement condition, and raw-token non-storage/logging rule. | **Corrected in design.** Rotation and revocation tests remain unrun. |
| PostgreSQL float finiteness and Prisma support were not implementable as described. | Replaced scalar floating `isfinite()` with a documented raw-SQL `quasar_is_finite_float8(float8)` helper; specified PostgreSQL 16 migration/introspection and exact Prisma v6 patch pin before implementation, with reviewed raw SQL for unsupported constraints/indexes/grants. | **Corrected in design.** Migration compatibility remains unverified until PostgreSQL 16/Prisma CI applies and introspects actual migrations. |
| Permanent room/node floors and vertical-core endpoint identity lacked enforceable relationships. | Added room/node composite floor references, vertical core kind/landing keys and shared core references for edge endpoints, floor-delta/same-floor checks, and explicit tests for cross-core edges. | **Corrected at design level.** Composite keys, nullable FK behavior and all DDL must be validated by migration tests before runtime use. |
| RBAC matrices disagreed across the security, API and feature documents. | Retained the shared role/capability matrix; API availability and metadata endpoints remain separated. | **No policy redesign needed.** Reconcile mechanically again when endpoints are implemented; default deny remains required. |
| Canonical floor image could be chosen without verified approval. | Kept the Phase 0.2 SHA-256/dimension manifest unchanged, preserved both variants, removed `floors.underlay_asset_id`, and specified a partial unique index plus approval check. APIs return no canonical underlay until a human approves one variant per floor. Byte size cannot select the canonical file. | **Corrected in design; human approval remains pending.** The prior manifest has seven floors, both source variants, exact formats/dimensions/aspect ratios and hashes. Human comparison of actual visual content and corner registration is still required before selecting any canonical variant. |
| Old report said “Milestone 9,” audit status was stale, and links were machine-specific. | Established Phase 0 through Phase 8 with named acceptance gates; marked the Phase 0.2 report as superseded and withdrew its unsafe outbox claim; refreshed backend/route audit status and relative links. | **Corrected.** “Milestone 9” is not an established project milestone. |

## Preservation and route contract

The architecture continues to preserve the existing seven floors, 160 rooms, 468 navigation nodes, 492 navigation edges, stable source IDs, verification classes (103 cross-checked, 47 drawing-only, 10 conflicts), two unlocated spaces, floor geometry, via coordinates and seven original overlays. Phase 1 import must assert exact counts, IDs and field-level hashes and must be repeatable. Source data and images were not modified in this pass.

The route contract still preserves `012 Administration → 001 Workshop`: 87.01 m, 29 graph nodes, 44 expanded geometry points and 10 direction steps. Expanded points are distinct from graph nodes and edges. NavigationPage and `VppAtlasMap` consume the same authoritative backend route object. Graph connectivity remains distinct from physical route validity; walls, doors, room interiors, open-to-sky geometry and onsite conditions need human review. Reversed via geometry, vertical core/landing consistency, step-free uncertainty warnings, event expiry, temporary closures and stale revisions are explicit design requirements.

## Files corrected

- `DATABASE_DESIGN.md`
- `DATA_MIGRATION_PLAN.md`
- `ROUTE_UPDATE_DESIGN.md` (restored and replaced with the Phase 0.3 synchronization specification)
- `ROUTE_ENGINE_DESIGN.md`
- `BACKEND_ARCHITECTURE.md`
- `API_CONTRACT.md`
- `SECURITY_PLAN.md`
- `TESTING_PLAN.md`
- `PHASE_0_2_CORRECTION_REPORT.md` (superseded status and withdrawn unsafe claims)
- `BACKEND_AUDIT.md` and `ROUTE_GRAPH_AUDIT.md` (historical status clarified)

## Readiness decision

**Architecture documentation is ready to enter Phase 1 (Database & Import).** The event graph's cross-row reciprocity rules are explicitly assigned to deferred PostgreSQL constraint triggers and its typed endpoint columns and indexes are specified for raw SQL migration. This is not approval of runtime implementation: no schema has been applied, no import has run, no concurrent outbox/SSE/session tests have passed, and physical route accuracy remains unverified. Phase 1 acceptance must compile/apply/introspect the PostgreSQL 16 schema, prove idempotent preservation and rollback, and execute the listed concurrency and constraint tests before the database/import is treated as complete.

The Phase 0.2 review remains the authoritative record of its findings; neither historical Codex review was modified. Git status could not be obtained because this workspace directory has no Git metadata (`git status` reported “not a git repository”). Changes were limited to the documentation files listed above.
