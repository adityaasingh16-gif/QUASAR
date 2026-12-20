# QUASAR 5.0 — Independent Final Phase 0.3 Review

**Review scope:** Independent review of the Phase 0.1/0.2 findings, Phase 0.2 correction report, Phase 0.3 correction report, current architecture documents, repository layout, and source data shape. Documentation review only: no database, migrations, dependency installation, source/data/image modifications, or tests were performed.

## Required decision

**NOT APPROVED — Critical architecture blockers remain.** Phase 1 (Database & Import) should not begin until the database access/function contract is made executable and least-privileged, a supported/pinned ORM version is selected, invalid or incomplete FK/index/function specifications are resolved, and event-manager ownership is enforced. The serialized outbox counter is the correct direction and is gap-safe under its stated transaction protocol; the remaining blockers are the security and implementability of the protocol, not a counter-order counterexample.

## Findings

### C-01 — Outbox counter protocol is sound in principle, but its security boundary is not implementable as documented

**Severity: Critical — Blocks Phase 1.**

**Evidence:** `DATABASE_DESIGN.md` §3.5 describes a singleton Boolean-keyed `outbox_state`, one `(TRUE,0,1)` seed, an explicit-ID outbox table, and an `UPDATE ... RETURNING` allocator at lines 96–100. `ROUTE_UPDATE_DESIGN.md` “Transactional event ID allocation” says the row lock remains held through the enclosing transaction. However, no executable `CREATE FUNCTION` definition is supplied: there is no concrete argument/return signature, function body, owner, exact `SET search_path`, ownership/grant script, or executable `REVOKE ALL ON FUNCTION ... FROM PUBLIC` / `GRANT EXECUTE ...` statement. The role table at `DATABASE_DESIGN.md` §2 grants `quasar_app` DML on domain tables, while `BACKEND_ARCHITECTURE.md` §3 says “database privileges prevent bypass.” Those privileges do not prevent an application path from changing a domain row without calling the outbox helper. `TESTING_PLAN.md` §2.3 steps 1–3 (lines 30–32) still says the test transaction directly allocates and inserts an outbox row, contradicting the documented prohibition on direct runtime outbox inserts at `DATABASE_DESIGN.md` line 98.

**Technical assessment:** If every event-producing mutation updates domain rows, revisions and audit rows, calls one allocator/append function in the same transaction, and commits while holding the counter-row lock, then a later writer cannot allocate a higher ID before the earlier writer commits or rolls back. Multiple IDs allocated in one transaction can be contiguous; rollback removes both the counter increment and its outbox rows. Under those assumptions, the numeric replay cursor does not have the former sequence/xid inversion counterexample. I found no counter-order counterexample in that protocol. The current documents do not adequately establish the assumptions or secure the privileged function.

**Implementation consequence:** A function created with PostgreSQL’s default PUBLIC execution grant, an unsafe/writable search path, or an overly privileged owner can expose a privileged write surface. Conversely, if direct app table writes remain possible, domain state can commit without revision/outbox updates and SSE/cache consumers can stay stale. The current test cannot run under the stated grants.

**Required correction:** Specify the actual PostgreSQL 16 function and grants. Prefer a dedicated `NOLOGIN` owner with only the required counter/outbox privileges; use a fixed trusted search path with fully qualified objects and no untrusted schema writable by callers; explicitly revoke function execution from PUBLIC and grant only the intended role. Choose one enforceable write boundary: route all domain mutations through reviewed transaction helpers and prohibit alternate code paths, or use DB procedures/triggers/privileges that prevent unpaired domain writes. Rewrite the test to call the append function inside the same outer transaction as domain/revision/audit changes. Test rollback, two concurrent allocators, multi-event batches, denied direct writes, and function privilege escalation attempts.

### C-02 — Prisma v6 is unpinned and no longer supported

**Severity: Critical — Blocks Phase 1.**

**Evidence:** `DATABASE_DESIGN.md` §1 and `BACKEND_ARCHITECTURE.md` §1 require “Prisma ORM v6” while deferring an exact patch pin until before implementation. There is no backend manifest in the audited project that pins a Prisma CLI/client pair. Prisma’s official [release-status page](https://www.prisma.io/docs/orm/release-status) states that Prisma ORM 6 support ended on **19 November 2026**; the current review date is 18 December 2026. Prisma’s v6 [supported-databases page](https://www.prisma.io/docs/orm/v6/reference/supported-databases) does list PostgreSQL 16, but that does not restore security maintenance for v6.

**Implementation consequence:** Phase 1 would start from an unsupported, unspecified toolchain and could encounter security fixes, migration behavior, and generated-client incompatibility without a reproducible version baseline.

**Required correction:** Select a currently supported Prisma major/version that supports PostgreSQL 16, pin exact aligned CLI and client versions, and document which schema constructs remain migration-owned raw SQL. Keep the existing raw-SQL/introspection strategy, but run schema apply and introspection checks with the pinned toolchain before approval. Do not proceed with the v6 proposal as written.

### C-03 — Several PostgreSQL relationships and indexes remain pseudocode or invalid as written

**Severity: Critical — Blocks Phase 1.**

**Evidence:** `DATABASE_DESIGN.md` §3.4 line 86 writes a foreign key as `(entrance_node_id,'entrance') → nav_nodes(id,kind)`. PostgreSQL foreign-key column lists require columns, not a literal expression. The parenthetical suggestion to add a generated constant or `entrance_kind` is not an actual chosen column/FK definition. In §3.3 lines 74–75, `event_nav_edges` describes typed endpoint fields and generated keys conceptually, then the unique index references `endpoint_a_key`/`endpoint_b_key` without giving their concrete generated-column declarations/expressions. The stated canonical-ID check and deferred venue/node trigger have no executable definitions. `quasar_is_finite_float8` at §1 line 9 is described by a signature and expression but not as a complete migration function statement. The condition target compatibility at §3.4 line 82 is explicitly left as an instruction to encode SQL rather than a defined check/trigger.

**Technical explanation:** Some design choices are implementable, but the submitted text is not the “actual proposed SQL” needed to confirm PostgreSQL 16 syntax, FK target keys, generated expressions, trigger timing, or supported Prisma introspection. A deferrable constraint trigger can validate reciprocal venue/node rows, but its trigger function, trigger events, row handling and delete/update semantics must be specified. In addition, `lift_outage` and `stair_closure` select a core by ID without a composite type reference or trigger, so the schema permits a lift outage targeting a stair core and vice versa. `vertical_core_landings(core_id,floor_level)` also omits `floor_id/building_id`; a node on a different building’s same-numbered floor can satisfy the stated landing FK if the model later contains multiple buildings.

**Implementation consequence:** The entrance FK cannot be created literally as shown. Event reverse-edge uniqueness or reciprocal venue checks may reference undeclared/underspecified columns, and invalid condition/core relationships could make routing apply a closure to the wrong facility. The generic building model does not guarantee that a core landing belongs to the node’s building.

**Required correction:** Before schema coding, provide exact DDL for the finite helper, typed QR entrance representation (for example a generated constant column plus `(id,kind)` FK), event endpoint columns/generated keys/index, condition type-to-target constraints, typed core references, and deferred constraint-trigger functions/triggers. Include exact FK column lists and referential actions. Tie core landings to a floor/building identity and ensure the node floor belongs to that core’s building. Then compile/apply and introspect this DDL on PostgreSQL 16 with the selected ORM version. This review did not execute SQL and does not claim any statement passed.

### C-04 — Event-manager authorization is role-wide, not ownership-scoped

**Severity: High — Blocks Phase 1 schema/API authorization design.**

**Evidence:** `SECURITY_PLAN.md` §2 grants `event_manager` RW on all events and related graph tables (line 25). `API_CONTRACT.md` §3 allows `event_manager` on `POST/PATCH /api/v1/admin/events` and `/:id` without an ownership predicate (line 53). `events` in `DATABASE_DESIGN.md` §3.3 has ID, slug, status, dates and version, but no creator/owner or event-manager assignment relation. Conditions, QR and announcements are labeled event-scoped/event-linked in the API and feature matrix, but no ownership mapping is present to evaluate those scopes. This was also called out as an implementation gate in `CODEX_PHASE_0_2_REVIEW.md` §RBAC.

**Implementation consequence:** A valid event-manager role can update or cancel another manager’s event, and could alter its venues, route graph, event conditions, QR identities or announcements if handlers only check role membership.

**Required correction:** Define event ownership/assignment (including bootstrap and reassignment) and a common authorization rule for every event-owned resource. Scope reads/writes by that relation or an explicit allowed-event association, including nested condition/QR/announcement targets. Add tests for owner, non-owner, unassigned event, cross-event target IDs, and `super_admin`. Do not rely on the role matrix’s phrase “event-scoped only” without a database/API enforcement mechanism.

### I-01 — Temporary condition target typing and expiry notifications are incomplete

**Severity: Important — Operational feature blocker; not a blocker to importing the static campus baseline if deferred.**

**Evidence:** `DATABASE_DESIGN.md` §3.4 line 82 allows `lift_outage` and `stair_closure` to target any `target_core_id`; no relationship ties those condition types to `vertical_cores.kind`. `ROUTE_UPDATE_DESIGN.md` “Temporary conditions and event lifecycle” says the worker “may transition” rows, but defines no polling interval or maximum transition/notification lag. Query-time time predicates keep route calculations from treating expired conditions as effective, but no outbox event is generated merely because wall-clock time crossed a scheduled start/end boundary until a worker processes the row.

**Implementation consequence:** A lift outage can be attached to a stair (or vice versa), and clients that depend on revisions/SSE can display stale condition/event state for an undefined interval even while a fresh route query is correct.

**Required correction:** Enforce core kind compatibility with a composite key/typed target or trigger; constrain ramp targets to ramp-capable nodes/edges. Define worker cadence, bounded backlog behavior and maximum notification delay, and specify client revalidation at scheduled boundaries. Keep query-time effectiveness as the immediate safety rule.

### I-02 — Test plan contradicts the restricted outbox write API

**Severity: Important — Blocks reliable acceptance evidence, but is resolved as part of C-01.**

**Evidence:** `TESTING_PLAN.md` §2.3 steps 1–3 (lines 30–32) instruct direct insertion into `outbox_events`, whereas `DATABASE_DESIGN.md` §3.5 line 98 denies the application role direct inserts and requires `append_outbox_batch`.

**Implementation consequence:** The documented concurrency acceptance test either fails on the required grants or tests a path production is not allowed to use.

**Required correction:** Use the actual append function in the test, and assert domain, revision, audit, counter, outbox and notification effects roll back/commit together under the real application role.

### I-03 — Asset approval identity is recorded, but review evidence is not

**Severity: Minor — Non-blocking for Phase 1 import while every canonical selection remains unset.**

**Evidence:** `DATABASE_DESIGN.md` §3.1 records `approved_by` and `approved_at`; `DATA_MIGRATION_PLAN.md` §1 requires visual comparison and approval, but defines no immutable comparison record, evidence reference, or rationale. No human sign-off evidence was found in the reviewed documents.

**Implementation consequence:** The approver and time can be identified, but the basis for selecting one variant cannot later be audited from the schema contract alone.

**Required correction:** Keep all seven floors without a canonical variant unless sign-off evidence exists. Before enabling selection, record a review result/evidence reference (both source hashes, floor assignment, comparison/corner registration outcome and reviewer decision) in an append-only audit record or dedicated review record. Do not infer approval from file size.

### I-04 — Old non-review correction document still contains machine-specific links

**Severity: Minor — Non-blocking.**

**Evidence:** `PHASE_0_1_CORRECTION_REPORT.md` still contains `file:///d:/...` links. The current `BACKEND_AUDIT.md` and `ROUTE_GRAPH_AUDIT.md` use relative links/status notes. Historical Codex review files were left untouched as required.

**Implementation consequence:** Some historical document links work only on the original Windows checkout; the current core design links are usable.

**Required correction:** If repository-wide portability is required, convert links in non-Codex historical correction reports to relative links in a separately authorized documentation cleanup. Do not edit the prior Codex review reports.

## Verified strengths and documented limitations

- **Outbox ordering: PASS conditionally.** The row-lock counter protocol is gap-safe if all event-producing writes use the append path in the same transaction. Sequence IDs, `xid8`, and snapshot xmin are no longer used as the replay cursor. No counter-order counterexample remains under those assumptions.
- **Outbox rollback/replay: PASS at design level.** Explicit IDs are allocated in a row-locked contiguous range; transaction rollback restores counter and rows. Replay uses a single snapshot for retained boundary, committed high-water mark and ordered rows; old cursors reset.
- **SSE: PASS at design level.** Per-instance tailers, LISTEN-before-snapshot, fallback polling, durable replay, client registration/buffering during replay, ID deduplication, restart rebuild, retention reset and bounded slow-client behavior are described. No runtime behavior was verified.
- **PostgreSQL finite float logic: PASS in principle.** The strict `v > -Infinity AND v < Infinity` predicate rejects both infinities and PostgreSQL NaN ordering; nested JSON coordinate finiteness remains an application/importer obligation. The helper still needs a complete executable migration definition.
- **Event vertical policy: PASS.** Event graph edges are same-floor only and cross-floor movement uses the permanent graph. This is unambiguous and avoids event-owned stairs/lifts.
- **Floor images: PASS for safe import policy; selection pending.** Both image variants and their hashes/dimensions are represented, canonical selection is gated by approval, and there is no `floors.underlay_asset_id` pointer. No visual review evidence was found; all seven canonical selections must remain unset until approved.
- **Campus source shape: PASS as source targets, not database state.** A read-only parse of `frontend/src/vppAtlas/campus.json` returned 7 floors, 160 rooms, 468 nodes, 492 edges, and 2 unlocated spaces. No database import exists. The report also preserves the 103/47/10 status split; no import was run here.
- **Route contract: NEEDS VERIFICATION at runtime.** The documents retain the 87.01 m benchmark and distinguish graph nodes from expanded geometry points; this review did not rerun the route calculation. Graph reachability is not proof of physical route validity. Drawing/onsite review remains pending.
- **Security session/RBAC basics: PASS at design level.** Random bearer generation, HMAC storage with key IDs, current/previous-key lookup, rotation, revocation, cookie/CSRF, exact-origin CORS and default-deny matrix are documented. Runtime controls remain unimplemented and untested; event ownership is the exception noted above.
- **Phase naming and current audit status: PASS with historical residue.** No active Phase 0.3 document presents “Milestone 9” as a real milestone; the Phase 0.2 correction report explicitly withdraws that historical claim. The backend and route audits are labeled historical. The separate Phase 0.1 correction report retains non-portable links as noted in I-04.

## Repository checkpoint prerequisite

Read-only inspection found no `.git` directory or file in the project, its parent `quasar 5.0` folder, `HACKATHON 2026-2027`, `D:\Gaurav`, or `D:\`. The project is therefore a standalone extracted directory, not a checkout nested in an ancestor Git repository. A `QUASAR5-Campus-Wayfinding-Project.zip` sibling archive exists, but it is not an active worktree or a reviewable clean-diff checkpoint. No Git command modified the workspace.

**Operational prerequisite before major Phase 1 edits:** establish and verify a recoverable source-control/backup checkpoint for this exact project directory, preserving the current contents and any user changes. Do not initialize or replace repository metadata as part of this review.

## Exact conditions required before Phase 1

1. Replace the Prisma v6 proposal with a supported major and pin exact aligned CLI/client versions with PostgreSQL 16 compatibility.
2. Publish executable SQL for `append_outbox_batch`, its non-login least-privilege owner, fixed trusted search path, explicit PUBLIC revoke/runtime grant, and all table grants. Ensure domain mutations cannot bypass the atomic helper; reconcile `TESTING_PLAN.md` to use it.
3. Resolve the invalid QR entrance FK representation and define exact event endpoint generated columns/indexes, condition-target checks, deferred trigger function(s), FK actions, and core-to-building-floor relationship as compilable PostgreSQL 16 DDL.
4. Add event ownership/assignment and enforce it on event, condition, QR and announcement endpoints for every `event_manager` request.
5. Add a defined lifecycle-worker cadence/maximum notification lag and typed condition-to-core/ramp compatibility before implementing the operational lifecycle worker.
6. Establish a verified repository/source backup checkpoint before any Phase 1 modifications.

No tests or SQL migrations were executed during this review. The report is saved at `docs/ANTIGRAVITY_PHASE_0_3_REVIEW.md`; no historical review was modified.
