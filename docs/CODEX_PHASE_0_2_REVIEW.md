# QUASAR 5.0 — Independent Phase 0.2 Architecture Review

**Review type:** Documentation and source-data review only. No database or schema was created, no dependencies installed, no application/source/data/image files changed, and no tests executed. The existing `nav.ts` benchmark was recalculated read-only against `campus.json`; the seven embedded/separate image pairs were independently hashed and their JPEG dimensions decoded. PostgreSQL behavior was checked against PostgreSQL 16 documentation.

## Required decision

**NOT APPROVED — critical architecture blockers must be corrected before Milestone 1.** Phase 0.2 materially improves the image manifest and describes the right direction for sessions, lifecycle, event graph and SSE. However, the proposed `txid`/`xmin` plus numeric-ID cursor is still not gap-safe, the schema contains PostgreSQL 16 incompatibilities, and permanent vertical edges are not relationally constrained to the same core. The `Milestone 9` references are not defined by the project plan. Several unimplemented guarantees are described as corrected even though the test plan itself defers their verification.

Classification meanings: **PASS** = adequate at documentation level; **NEEDS CORRECTION** = contradictory, technically invalid, or incomplete; **NEEDS VERIFICATION** = specified but implementation/evidence does not exist. “Blocks Milestone 1” refers to creating the planned PostgreSQL schema/importer from these specifications.

## 1. Eight original blockers

### 1. Floor-plan image comparison — PASS with a remaining schema gate

- **Severity:** High (asset fidelity); no canonical has been selected.
- **Original issue:** Phase 0.1 inferred image quality from file size and did not preserve/compare both variants adequately.
- **Proposed correction:** `docs/DATA_MIGRATION_PLAN.md` §1 adds per-floor hashes, sizes, dimensions and aspect ratios; preserves both as `media_assets`/`floor_asset_variants`; leaves selection pending human rendered alignment review against `underlay.corners`.
- **Independent verification:** I decoded the JPEG headers and independently computed SHA-256 for all 14 files/embedded payloads. Every full 64-character digest, byte size, and dimension in the manifest matches the source. Example floor 0: embedded `1500×614`, 83,693 B, SHA-256 `b3b2…13c9`; overlay `1600×1163`, 177,390 B, SHA-256 `da3b…5de8`. The manifest correctly recognizes these are different crops/aspect ratios; file size is no longer used as proof of correctness. Each floor is paired with its corresponding `floor-N.jpg`; both original source representations remain untouched. The migration plan does not select a canonical version and requires a human to inspect both rendered against the corners before setting one.
- **Remaining problem:** Human visual approval is explicitly pending, not completed. `DATABASE_DESIGN.md` §3.1 has independent `is_canonical`, `selection_status`, and `floors.underlay_asset_id` fields but no constraint requiring the selected asset to be an approved variant for that same floor, no at-most-one canonical variant per floor, and no consistency check between the variant flag and floor pointer. The importer is the only stated gate.
- **Consequence:** A later code path or manual SQL could serve an unapproved/misassigned asset despite the stated review gate.
- **Required correction:** Add a database-enforced approved-variant selection relation (or a documented, tested single-writer procedure) that prevents a floor pointer to another floor's/unapproved asset and prevents multiple canonical variants. Keep both variants and keep the floor pointer null until signed approval. Treat human visual approval as **NEEDS VERIFICATION** until signed.
- **Blocks Milestone 1?** **Yes, unless** Milestone 1 is explicitly limited to archiving both variants with no canonical pointer and the importer rejects any attempted selection absent approval. The current importer is only planned.

### 2. Gap-safe outbox cursor — NEEDS CORRECTION (critical)

- **Severity:** Critical.
- **Original issue:** `BIGSERIAL` order is not commit order; a later commit could be skipped behind a cursor.
- **Proposed correction:** `docs/ROUTE_UPDATE_DESIGN.md` §1 adds `txid xid8 DEFAULT pg_current_xact_id()` and filters `txid < pg_snapshot_xmin(pg_current_snapshot())`, then advances a cursor using event `id`.
- **Independent verification:** PostgreSQL 16 supports `xid8`, `pg_current_xact_id()`, snapshots and `pg_snapshot_xmin()`. PostgreSQL documents `xmin` as the lowest transaction ID still active; lower transaction IDs are completed/visible or aborted. That horizon says nothing about the independent `BIGSERIAL id` ordering. The stated HWM proof is false because transaction-ID order and sequence-allocation order can diverge.
- **Counterexample:** Transaction C obtains an older xid and pauses before inserting its outbox row. Transaction A obtains a newer xid, inserts outbox `id=100`, and remains open. C then inserts `id=101` and commits. A reader sees C as `< snapshot xmin` while A remains active, returns row 101 and advances the HWM to 101. When A commits, its row 100 becomes eligible, but `WHERE id > 101` permanently excludes it. A client then deduplicating by `id <= lastProcessedEventId` also discards it. The proposed test only has A obtain `id=100` before B obtains `id=101`; it does not test this xid/sequence inversion.
- **Consequence:** Lost invalidations and SSE updates; a connected client can retain stale room, condition, event or route state indefinitely. Restart/replay with the same numeric cursor does not repair the skipped row.
- **Required correction:** Do not claim a safe numeric high-water mark from `txid < xmin`. Use a cursor whose order is tied to commit visibility (for example, a deliberately serialized transactional cursor/commit log or logical decoding with commit LSN), or implement a proven gap-tracking protocol that cannot advance past unresolved lower IDs. Add the counterexample above to the concurrency test. Do not advance client `Last-Event-ID` past an unresolved event.
- **PostgreSQL reference:** [PostgreSQL 16 snapshot functions](https://www.postgresql.org/docs/16/functions-info.html) define the snapshot horizon; it is a transaction-ID horizon, not a sequence-ID ordering guarantee.
- **Blocks Milestone 1?** **Yes.** Outbox schema and migration tests are part of the initial design, and the central delivery guarantee is invalid.

### 3. Multi-instance SSE and recovery — NEEDS CORRECTION

- **Severity:** Critical for live updates; high for process recovery.
- **Original issue:** Competing `SKIP LOCKED` dispatchers do not broadcast to clients attached to other instances.
- **Proposed correction:** `docs/ROUTE_UPDATE_DESIGN.md` §2 uses a non-competing per-instance tailer, `LISTEN/NOTIFY`, one-second polling, local cursors and client replay; `docs/BACKEND_ARCHITECTURE.md` §4 repeats it.
- **Independent verification:** Non-competing tailers on distinct PostgreSQL sessions are the right fanout shape, and `NOTIFY` is delivered to all currently listening sessions on commit. The design still depends on the flawed numeric HWM in finding 2. It does not specify listener startup/restart ordering, how a tailer rebuilds its graph/cache and chooses its starting cursor after restart, or how a client replays if the accepting instance's local tailer has not caught up. `lastSafeEventId` is described as local but has no durable checkpoint or exact initialization algorithm. PostgreSQL documents a `LISTEN` startup race and recommends committing `LISTEN` first, then inspecting database state in a new transaction, then relying on notifications; no such sequence is specified. Polling can recover only if its cursor/query cannot skip rows.
- **Consequence:** Missed live events around instance startup, reconnect or a skipped cursor; an instance may serve a stale graph after restart.
- **Required correction:** Specify startup as LISTEN-then-snapshot/reconcile with a race-safe cursor, full cache load from a consistent DB revision, then tail and broadcast; reconnect must replay from a provably safe cursor. Keep notification as a wake-up hint and durable table as source of truth. Include notification loss, listener restart, stale local cursor and catch-up tests.
- **References:** [PostgreSQL 16 LISTEN](https://www.postgresql.org/docs/16/sql-listen.html) documents the setup race; [PostgreSQL 16 NOTIFY](https://www.postgresql.org/docs/16/sql-notify.html) documents post-commit delivery and listener behavior.
- **Blocks Milestone 1?** **Yes**, as a correction to the outbox/revision contract and startup semantics before schema and API decisions are fixed.

### 4. Temporary condition and event lifecycle — NEEDS CORRECTION

- **Severity:** High.
- **Original issue:** Scheduled records were not promoted/expired consistently and event worker behavior was vague.
- **Proposed correction:** `docs/ROUTE_UPDATE_DESIGN.md` §3 gives `scheduled → active → expired` plus `cancelled`, time-effective filters and idempotent `SKIP LOCKED` transitions; it emits revision/outbox only for rows actually updated.
- **Independent verification:** The main lifecycle is substantially specified and scheduled items are time-filtered. But the predicates use `status <> 'cancelled'` plus the time window, which also treats an `expired` row with a future end time as effective. State and effective time should agree. `events` are listed with `starts_at/ends_at` in the database, while the shared predicate example calls `effective_start/effective_end`; the route update doc later differentiates them, but the correction report says identical predicates. The 60-second worker also means SSE notifications for state transitions can lag the effective boundary even though query reads change immediately.
- **Consequence:** Manually/imported inconsistent states can reactivate an `expired` event/condition; client notifications can lag the point the route engine changes behavior.
- **Required correction:** Define effective state as `status IN ('scheduled','active') AND start <= now AND end > now`, with `cancelled/expired` always inactive; specify the separate columns per table. Document the maximum 60-second notification delay or add boundary scheduling. Test inconsistent status/time rows, cancellation during worker contention, worker retries and revision/outbox atomicity.
- **Blocks Milestone 1?** **Yes** for schema/API lifecycle consistency; implementation tests can follow, but state semantics must be fixed before importing statuses and wiring consumers.

### 5. Event graph integrity — NEEDS CORRECTION (critical schema defect)

- **Severity:** Critical.
- **Original issue:** Event nodes/edges/venues were not guaranteed to belong to the same event or floor, and reversed duplicates were possible.
- **Proposed correction:** `docs/DATABASE_DESIGN.md` §3.3 adds same-event and floor composite FKs, endpoint checks and a canonical uniqueness expression.
- **Independent verification:** Same-event composite FKs and floor columns are progress, but the stated `UNIQUE (event_id, COALESCE(...), ...)` is written as a table-level `UNIQUE` constraint. PostgreSQL table `UNIQUE` constraints accept column names, not expressions; this requires a `CREATE UNIQUE INDEX` expression index in the migration. The same section's endpoints are mostly event-only and same-floor, which can be valid if event routes always connect onto permanent graph nodes on the same floor; the document does not state that this is the only supported event graph topology. `event_venues.event_node_id` and `event_nav_nodes.venue_id` are nullable reciprocal references without a constraint that they identify the same one-to-one pair; a venue can have no event node or point to a different same-event node. The `UNIQUE` expression also does not state the edge identity/kind policy. Cross-floor/event vertical transitions are not represented in event edges; they must use permanent vertical routing, which should be explicit.
- **Consequence:** Migration fails when the expression is emitted as table DDL, or a valid schema permits mismatched venue/node association or duplicate/unsupported event route links.
- **Required correction:** Define `CREATE UNIQUE INDEX ... ON event_nav_edges (event_id, (expression), (expression))` in raw SQL migration (or use generated normalized key columns and ordinary unique constraints); define exactly-one and reciprocal venue-node linkage, same-floor event-edge policy and permanent-node connection rules. Add negative tests for cross-event, mismatched venue/node, reversed duplicate and cross-floor cases.
- **PostgreSQL reference:** [PostgreSQL 16 unique constraints](https://www.postgresql.org/docs/16/ddl-constraints.html) use a set of columns; [expression indexes](https://www.postgresql.org/docs/16/indexes-expressional.html) are the supported mechanism for uniqueness over expressions.
- **Blocks Milestone 1?** **Yes.** The documented schema is not directly executable as written and event routes are an in-scope data model.

### 6. Session token security — PASS with key-rotation correction

- **Severity:** High.
- **Original issue:** Raw bearer token appeared to be stored as `admin_sessions.id`.
- **Proposed correction:** `docs/SECURITY_PLAN.md` §1 and `docs/DATABASE_DESIGN.md` §3.5 now use a 32-byte random cookie token, store only HMAC-SHA256 in a `token_hash` column, look up by hash, revoke on logout/disable and set idle/absolute expiry.
- **Independent verification:** This corrects the raw-token-at-rest flaw. API contract describes hashed sessions; raw cookie token is stated never to enter DB/logs. Rotation and revocation behavior are present.
- **Remaining problem:** `SECURITY_PLAN.md` §3 says `SESSION_HMAC_KEY` has `CURRENT` + `PREVIOUS` dual-key verification, but §1 lookup describes a singular HMAC lookup and the schema has no `key_id`/key version. It is unclear how existing sessions remain verifiable after key rotation. Tests cover hash equality but not key rotation.
- **Consequence:** Rotating the HMAC secret may invalidate every live session, or an implementation may accidentally weaken verification to make them work.
- **Required correction:** Define key-versioned token hashes or compute candidate HMACs using current and previous keys until old sessions expire/revoke; test rotation and removal of the previous key. Continue logging only correlation/session row IDs, never the cookie bearer or CSRF secret.
- **Blocks Milestone 1?** **Yes** for the session-table contract and session implementation; small but security-sensitive schema clarification.

### 7. Database validation and PostgreSQL/Prisma compatibility — NEEDS CORRECTION (critical)

- **Severity:** Critical.
- **Original issue:** Schema left key data invariants to prose or application code and had incomplete event/QR/condition/vertical checks.
- **Proposed correction:** `docs/DATABASE_DESIGN.md` §1 and §3.1–3.5 claims scalar `isfinite()` checks, JSON checks, canonical IDs, QR and condition compatibility, vertical landing FKs, same-floor/vertical edge rules and accessibility consistency; Zod validates nested geometry.
- **Independent verification:** Multiple corrections are valid in principle: typed QR type-to-column checks, target compatibility checks, composite floor links and nested importer Zod checks are useful. But PostgreSQL 16 cannot implement the schema verbatim:
  1. **`isfinite(double precision)` is not a PostgreSQL 16 function.** Its documented `isfinite` overloads are for date/time/interval, not `real`/`double precision`. This occurs throughout `DATABASE_DESIGN.md` §3.1–3.3 and prevents creation of those checks. PostgreSQL float supports `Infinity`, `-Infinity` and `NaN`; use a compatible constraint (for example, strict bounds against infinities with NaN-aware behavior) or a carefully defined immutable helper. [PostgreSQL 16 date/time functions](https://www.postgresql.org/docs/16/functions-datetime.html), [numeric floating special values](https://www.postgresql.org/docs/16/datatype-numeric.html).
  2. **Expression `UNIQUE` syntax is invalid as a table constraint** in event edges, as described in blocker 5; use a unique expression index or stored generated key columns. [PostgreSQL 16 expression indexes](https://www.postgresql.org/docs/16/indexes-expressional.html).
  3. **Permanent vertical-edge core matching is not enforced.** `nav_edges` requires adjacent floor difference for `stair`/`lift`, but does not prove both endpoints have the same `core_id` and corresponding `core_kind`. The `vertical_core_landings` FKs only prove each stair/lift node is at some landing for its core; a stair edge could connect an `S1` node to an `S2` node. The route design's “matching core_id” rule is stronger than the DB constraints. Add a `core_id` edge reference with composite checks/FKs or a DB trigger plus importer validation and negative tests.
  4. **Destination-to-room floor integrity is missing.** `nav_nodes.room_id` references `rooms(id)` but does not composite-reference the room's `(id,floor_id,floor_level)`. A destination node can be on a different floor than its room. Same issue for `event_venues.room_id` vs its declared floor. Add composite FKs/unique targets.
  5. **Canonical floor-image approval is not enforced** (blocker 1): floor pointer can refer to an arbitrary asset; canonical/approved selection is a per-row flag, not a constrained per-floor state.
  6. **Prisma implementation boundary is unspecified.** `xid8`, expression indexes, check constraints and deferrable constraints require deliberate migration SQL/raw query handling depending on Prisma version; the architecture does not pin a Prisma version or state how `xid8` is represented/accessed. Prisma documents unsupported PostgreSQL features as requiring custom migration SQL, and custom database types may be unavailable through generated client APIs. [Prisma unsupported database features](https://www.prisma.io/docs/orm/v6/prisma-migrate/workflows/unsupported-database-features), [Prisma unsupported types](https://www.prisma.io/docs/orm/v6/prisma-schema/data-model/unsupported-database-features).
- **Consequence:** Migrations fail on nonexistent functions/invalid constraints, or malformed data can pass the remaining relational checks, corrupting routes and floor/room mapping.
- **Required correction:** Replace invalid SQL, pin Prisma version and explicitly separate Prisma-managed models from custom SQL migration/query needs; add permanent edge/core and destination/room composite integrity; make visual asset approval enforceable. Add a migration parse/apply test to a disposable PG16 instance before approving the schema.
- **Blocks Milestone 1?** **Yes.** At least two specified DDL expressions are not executable on PostgreSQL 16, and vertical/room graph integrity is a core schema guarantee.

### 8. RBAC — PASS across the three named documents

- **Severity:** Moderate.
- **Original issue:** Room availability and metadata permissions differed between API, feature matrix and security plan.
- **Proposed correction:** `docs/SECURITY_PLAN.md` §2 is the authoritative matrix; `docs/API_CONTRACT.md` §3 splits metadata edit and availability endpoints; `docs/FEATURE_INTEGRATION_MATRIX.md` §3 repeats availability roles.
- **Independent verification:** Room metadata is campus_editor/super_admin; room availability is facilities_ops/campus_editor/super_admin; core status is facilities_ops/super_admin; event manager writes are scoped; viewer is read-only. The three requested documents are aligned for these capabilities.
- **Remaining problem:** API conditions, QR and announcement endpoints express event_manager as “event-scoped only”/“event-linked only”; the security matrix matches this concept, but the exact event ownership check must be enforced for every referenced event and target. This is an implementation gate, not a contradiction in current tables.
- **Required correction:** Retain matrix as single source of truth; add endpoint-level authorization tests proving event managers cannot mutate another event or permanent facilities data.
- **Blocks Milestone 1?** **No** as a documentation blocker; authorization tests block the relevant API release.

## 2. Additional architecture and source compatibility checks

### Campus data and image preservation

- **PASS (source-level):** The image manifest's SHA-256 hashes, byte sizes and pixel dimensions match the checked-in seven embedded and seven external images. No application/data/image files were changed by this review. Migration plan preserves both variants in separate asset rows and keeps selection pending.
- **NEEDS VERIFICATION:** Human rendered alignment review has not happened. Manifest aspect ratios for embedded images do not exactly match the geometric corner-frame aspect on every floor (for example floor 6 is about 5.8% higher); do not treat aspect similarity as alignment proof. Keep the sign-off gate open and record reviewer/date/evidence.
- **NEEDS CORRECTION:** `floor_asset_variants` has no one-canonical-per-floor or “canonical implies approved” invariant. `floors.underlay_asset_id` is not constrained to that floor's approved variant.
- **NEEDS VERIFICATION:** Importer and source protection tests are plans only. No data import has been run.

### Route contract and benchmark

- **PASS (document contract):** `ROUTE_ENGINE_DESIGN.md` §1 requires one backend response passed unchanged from `NavigationPage` to `VppAtlasMap`; the renderer does not calculate/fetch a second route. §2 preserves edge-distance sum and endpoint-inclusive via expansion. §3 specifies event conditions, vertical connections and snapshot revisions.
- **PASS (read-only benchmark):** I recalculated with the installed local TypeScript runner and current `nav.ts`/`campus.json`: `F0-012@0 → F0-001@0` gives **87.01 m**, **29 graph nodes**, **44 expanded nodes**, and **10 steps**. This confirms current frontend data/code contract, not a backend implementation.
- **NEEDS CORRECTION:** Permanent nav edge SQL does not enforce the route design's same-core vertical transition rule. Event graph and destination floor constraints are also incomplete (blocker 7).
- **NEEDS VERIFICATION:** Physical validity remains explicitly NOT VALIDATED in `ROUTE_GRAPH_AUDIT.md` §4. This is an acceptable later route-quality gate only if routes are represented as graph-derived/unverified until human plan/onsite review; graph connectivity is not physical accuracy.

### Outbox, lifecycle and revision behavior

- **NEEDS CORRECTION:** HWM is still unsafe (blocker 2); notification does not fix a bad cursor.
- **NEEDS VERIFICATION:** `pg_notify` is a wake-up only, which is appropriate because the tailer rereads durable rows. But the startup LISTEN/reconcile order and local cache rebuild after restart are absent. Notifications are not durable; restart recovery depends entirely on a correct replay cursor.
- **NEEDS CORRECTION:** Lifecycle state/time consistency needs a status-aware predicate and an explicit bounded notification lag (blocker 4).
- **PASS (design direction):** Transaction writes include domain update, audit, revision, outbox and `pg_notify`; `If-Match` is extended across the main mutation endpoints and tests cover concurrent conflicts.

### Dependency/infrastructure and naming

- **PASS:** No Redis, broker or new separate service is introduced. PostgreSQL `LISTEN/NOTIFY` plus tailing is within the chosen database infrastructure. No packages are installed by the correction report or this review.
- **NEEDS CORRECTION — “Milestone 9”:** `PHASE_0_2_CORRECTION_REPORT.md` §§1–2 repeatedly says outbox/runtime tests occur in “Milestone 9.” The repository has an integration plan with nine numbered implementation steps, not a defined “Milestone 9”; the stated project execution model is Phase 0 through Phase 8. The report does not establish Milestone 9 as an official internal milestone. Treat this as a naming inconsistency, not a valid milestone. Use **Phase N — named deliverable/gate** consistently; for example, say “Phase 1 database/outbox integration tests” where they validate Phase 1 work, and reserve “Phase 8 verification gate” for final cross-system checks if that is where the project plan puts them. Update all “Milestone N” references to the agreed phase/gate map.
- **NEEDS CORRECTION — stale phase labels/status:** `BACKEND_AUDIT.md` still calls readiness “blocked pending Phase 0.1 architecture corrections review” although Phase 0.2 is now the review; `ROUTE_GRAPH_AUDIT.md` remains titled Phase 0.1 corrected. Mark the latter as a baseline audit or update its status and link to the 0.2 review so readers do not mistake stale status for current.
- **NEEDS CORRECTION — cross-document links:** The correction report uses `file:///d:/...` links. These are machine-specific and nonportable in repository viewers. Replace with relative Markdown links such as `[DATABASE_DESIGN.md](DATABASE_DESIGN.md)`.

## 3. Detailed issue register (severity and Milestone 1 impact)

| Severity | Document / section | Evidence and technical explanation | Implementation consequence | Required correction | Blocks M1? |
|---|---|---|---|---|---|
| Critical | `ROUTE_UPDATE_DESIGN.md` §1; `TESTING_PLAN.md` §2.3 | `txid < snapshot_xmin` proves transaction IDs below the active horizon are resolved, but numeric `id` can be allocated in a different order. Older-xid C can commit `id=101` while newer-xid A holds `id=100`; HWM 101 then skips A after commit. Test does not cover this inversion. | Lost events/revisions and stale clients. | Replace numeric HWM with provably gap-safe committed cursor; add inversion test. | Yes |
| Critical | `DATABASE_DESIGN.md` §3.1–3.3 | `isfinite()` is used on `DOUBLE PRECISION`; PostgreSQL 16 documents it for date/time/interval, not float. | Migration fails to create checks. | Use PostgreSQL-supported NaN/infinity checks or a defined helper and apply consistently. | Yes |
| Critical | `DATABASE_DESIGN.md` §3.3 | `UNIQUE (... COALESCE(...))` is written as a table constraint; expressions require a unique expression index. | Event graph migration fails. | Emit a `CREATE UNIQUE INDEX` with expressions in raw migration SQL or normalize to generated columns then ordinary UNIQUE. | Yes |
| Critical | `DATABASE_DESIGN.md` §3.3, `ROUTE_ENGINE_DESIGN.md` §3 | Nav edge checks constrain floor deltas but do not require matching endpoint `core_id`/kind. | Routes can connect wrong stair/lift cores. | Add core-aware composite edge reference/trigger and negative tests. | Yes |
| High | `DATABASE_DESIGN.md` §3.3 | Destination node `room_id` FK is not composite with room floor; event venue room and floor can disagree. | Room highlight/route can land on wrong floor. | Composite `(room_id,floor_id,floor_level)` FK/unique keys. | Yes |
| High | `DATABASE_DESIGN.md` §3.1; `DATA_MIGRATION_PLAN.md` §1 | Asset selection has flags and pending status, but floor pointer is not constrained to approved same-floor variant and multiple canonical flags are allowed. | Unapproved/wrong floor image can be served. | Enforce approval and one canonical per floor, or strictly withhold pointer in M1 until approved. | Conditional yes |
| High | `ROUTE_UPDATE_DESIGN.md` §2; `BACKEND_ARCHITECTURE.md` §4 | Per-instance tailers are right in principle, but startup LISTEN race, cursor initialization and cache rebuild/replay after restart are not specified. | Instance may start stale or miss notifications around restart. | LISTEN, then snapshot/reconcile, then tail using corrected cursor; define full graph rebuild. | Yes for contract |
| High | `SECURITY_PLAN.md` §§1,3; `DATABASE_DESIGN.md` §3.5 | Current+previous HMAC key rotation is claimed, while lookup only specifies one HMAC and no key ID. | Rotation invalidates sessions or causes inconsistent verification. | Key version/hash scheme and dual lookup until expiry; test rotation. | Yes for session schema |
| High | `ROUTE_UPDATE_DESIGN.md` §3; `API_CONTRACT.md` §2 | Effective predicate excludes only cancelled rows, not expired status; event/condition fields differ; worker transition notices can lag 60s. | Inconsistent status may be treated active; clients can show stale status. | Require status in scheduled/active plus time window; document lag and table-specific columns. | Yes for state contract |
| High | `DATABASE_DESIGN.md` §3.3 | Event venue/node references are nullable and reciprocal but not required to agree; event edge index syntax and edge topology are incomplete. | Events may have dangling/mismatched routable venues or duplicated links. | Enforce one-to-one pair and explicit same-floor/permanent attachment policy; raw unique index. | Yes |
| Moderate | `BACKEND_ARCHITECTURE.md` §2; database docs | Prisma version is not pinned; `xid8` and advanced SQL constraints/indexes may require unsupported-type handling/raw migrations. | Schema drift/introspection surprises, inaccessible xid via generated client. | Pin Prisma version and specify raw SQL migration/query ownership and CI schema drift check. | Yes before schema coding |
| Moderate | `PHASE_0_2_CORRECTION_REPORT.md` §§1–2 | Says “Milestone 9,” while project plan enumerates Phase 0–8 and has no milestone map. | Work/test ownership and release gates ambiguous. | Normalize to phases with named gates or publish an explicit milestone map; recommend phase naming. | No by itself |
| Moderate | `BACKEND_AUDIT.md` status; `ROUTE_GRAPH_AUDIT.md` title | Current status text remains Phase 0.1 blocked; graph audit title is 0.1. | Readers can rely on stale readiness status. | Update status/link to Phase 0.2 or label historical baseline. | No by itself |
| Low | `PHASE_0_2_CORRECTION_REPORT.md` references | `file:///d:/...` links are local-machine paths. | Links fail outside the author's Windows checkout. | Replace with relative repository links. | No |

## 4. Items deferred or not proven

- Physical overlay and onsite route review remain explicitly deferred; acceptable for database import, not route-quality approval. No such review was performed.
- All proposed DB constraints, importer idempotency, failure rollback, session revocation, SSE fanout and RBAC are still **NEEDS VERIFICATION** because backend/schema/tests do not exist. The correction report's test descriptions are planned tests, not passed tests.
- The image manifest is independently verified against source bytes. Human visual selection is still pending; no canonical asset has been approved or selected by this review.
- The 87.01 m route benchmark was recalculated against the current frontend implementation/data and still matches; this does not validate physical route accuracy or a future backend.
- Existing campus data and image source files were read-only during this review.

## 5. Exact conditions required before Milestone 1

1. Replace the outbox `xmin`/numeric-ID HWM with a proven gap-safe cursor and add the transaction-ID/sequence-ID inversion test.
2. Correct PostgreSQL 16 DDL: replace float `isfinite()` calls and convert expression uniqueness to explicit unique indexes or generated-key constraints; pin Prisma version and specify custom SQL handling.
3. Enforce permanent vertical edge core identity and room/node floor identity in the schema or database triggers, not only route prose.
4. Make event graph/venue relationships executable and unambiguous, including canonical duplicate prevention, exact venue-node linkage, floor rules and endpoint ownership.
5. Enforce image approval before setting `floors.underlay_asset_id` (or keep it null and reject selection in importer until signed review); keep both image variants.
6. Resolve HMAC key rotation lookup and align lifecycle predicates/state transitions, including the notification delay.
7. Define safe tailer startup/restart reconciliation and cache rebuild using the corrected cursor.
8. Replace “Milestone 9” with the agreed Phase 0–8 naming/gate convention and update stale Phase 0.1 status references and machine-specific links.

**Decision: NOT APPROVED.** Start Milestone 1 only after conditions 1–7 are reflected consistently in the schema, migration, API and architecture specifications; condition 8 should be corrected in the same documentation pass to keep execution gates unambiguous.
