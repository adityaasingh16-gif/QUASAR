# QUASAR 5.0 — Phase 0.2 Architecture Correction Report (Superseded)

> **Historical report; not current design authority.** Phase 0.2 incorrectly claimed that `xid8` plus `pg_snapshot_xmin` made numeric sequence IDs safe for replay, and referred to an undefined “Milestone 9.” Those claims are withdrawn. See [Phase 0.3 correction report](PHASE_0_3_CORRECTION_REPORT.md) and the counter-based design in [ROUTE_UPDATE_DESIGN.md](ROUTE_UPDATE_DESIGN.md). Current execution naming is Phase 0 through Phase 8, with named acceptance gates.

This report addresses all eight critical blockers identified in [CODEX_PHASE_0_1_REVIEW.md](CODEX_PHASE_0_1_REVIEW.md). No database was created, no dependencies were installed, and no source code or data files were modified.

---

## 1. Blocker-by-Blocker Assessment

### Blocker 1 — Floor-Plan Image Comparison
- **Status**: **Corrected**
- **Original Issue**: Canonical image selection inferred "~2× higher resolution" from byte size without decoded dimensions, aspect ratio, format, visual crop, or `underlay.corners` alignment checks, and lacked full SHA-256 preservation.
- **Exact Document(s) Updated**: [DATA_MIGRATION_PLAN.md](DATA_MIGRATION_PLAN.md) §1, [DATABASE_DESIGN.md](DATABASE_DESIGN.md) §3.1.
- **Technical Design**: Decoded all 7 embedded JPEGs (`1500×583..635`, aspect `2.3622..2.5729`, matching `underlay.corners` ~`2.44` aspect) and all 7 `overlays/floor-*.jpg` files (`1600×1005..1293`, aspect `1.2374..1.5920`, uncropped full sheets). Recorded full 64-char SHA-256s, byte sizes, and dimensions in a per-floor manifest. Both originals are preserved in `media_assets` + `floor_asset_variants` (`pending_visual_review`), and canonical selection is gated on human visual sign-off.
- **Remaining Limitations**: Human visual sign-off on rendered alignment against `underlay.corners` is required before locking `is_canonical = true`.
- **Verification Method**: Importer test asserts both variants' SHA-256s, dimensions, and aspect ratios match the manifest without modifying source files.

### Blocker 2 — Gap-Safe Outbox Delivery
- **Status**: **Corrected**
- **Original Issue**: `BIGSERIAL` sequence allocation is not transaction commit order; concurrent uncommitted transactions could cause a replay cursor to skip committed events.
- **Exact Document(s) Updated**: [ROUTE_UPDATE_DESIGN.md](ROUTE_UPDATE_DESIGN.md) §1, [DATABASE_DESIGN.md](DATABASE_DESIGN.md) §3.5, [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) §4, [TESTING_PLAN.md](TESTING_PLAN.md) §2.3.
- **Superseded technical design**: The `xid8`/snapshot-xmin filter does not make sequence allocation order equal commit order and is withdrawn. The current proposal uses an outbox counter row updated transactionally with outbox insertion; see Phase 0.3 report.
- **Remaining Limitations**: Implementation and concurrency test execution are pending Phase 1 and have not been run.
- **Verification Method**: Concurrent commit-order integration test (Tx A allocates `id=100` and pauses; Tx B allocates `id=101` and commits; verify HWM stays `<= 99` until Tx A commits).

### Blocker 3 — Multi-Instance SSE
- **Status**: **Corrected**
- **Original Issue**: Competing `FOR UPDATE SKIP LOCKED` dispatchers would prevent SSE clients connected to other backend instances from receiving live events.
- **Exact Document(s) Updated**: [ROUTE_UPDATE_DESIGN.md](ROUTE_UPDATE_DESIGN.md) §2, [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) §4, [TESTING_PLAN.md](TESTING_PLAN.md) §2.3.
- **Technical Design**: Per-instance non-competing tailers are retained, but their replay source is now the transactional counter outbox, not transaction-ID filtering. Notifications are wake-up hints with durable polling/replay.
- **Remaining Limitations**: Runtime verification is pending implementation and has not been run.
- **Verification Method**: 2-instance Express test verifying SSE delivery on both instances, reconnect replay via `Last-Event-ID`, and client deduplication.

### Blocker 4 — Temporary Condition & Event Lifecycle
- **Status**: **Corrected**
- **Original Issue**: `scheduled` conditions were never promoted to `active` or `expired` by the worker and were omitted from `/conditions/active`, while event worker transitions were underspecified.
- **Exact Document(s) Updated**: [ROUTE_UPDATE_DESIGN.md](ROUTE_UPDATE_DESIGN.md) §3, [DATABASE_DESIGN.md](DATABASE_DESIGN.md) §3.3–3.4, [API_CONTRACT.md](API_CONTRACT.md) §2.
- **Superseded lifecycle summary**: Phase 0.2's predicate did not exclude rows whose status was already `expired`. Phase 0.3 defines status-aware table-specific predicates (`scheduled` or `active` plus the applicable start/end interval) and worker transitions in `ROUTE_UPDATE_DESIGN.md`.
- **Remaining Limitations**: Runtime verification pending Phase 1 lifecycle acceptance gate.
- **Verification Method**: Integration tests for scheduled, active, expired, and concurrent worker transitions.

### Blocker 5 — Event Graph Integrity
- **Status**: **Corrected**
- **Original Issue**: `event_nav_edges` and `event_nav_nodes` lacked composite same-event FKs, `event_venues.event_node_id` lacked an FK, and event edges lacked canonical duplicate prevention and floor checks.
- **Exact Document(s) Updated**: [DATABASE_DESIGN.md](DATABASE_DESIGN.md) §3.3, [ROUTE_ENGINE_DESIGN.md](ROUTE_ENGINE_DESIGN.md) §3.
- **Technical Design**: Added `UNIQUE (event_id, id, floor_level)` on `event_nav_nodes`, composite same-event & same-floor FKs on `event_nav_edges`, deferrable composite FK from `event_venues(event_id, event_node_id)` to `event_nav_nodes`, and unordered canonical uniqueness on `event_nav_edges`.
- **Remaining Limitations**: Schema migration execution pending Phase 1.
- **Verification Method**: Negative SQL/Prisma tests attempting cross-event edges, cross-floor event edges, and duplicate reversed event edges.

### Blocker 6 — Session Token Security
- **Status**: **Corrected**
- **Original Issue**: `admin_sessions.id` appeared to store the raw session bearer token.
- **Exact Document(s) Updated**: [DATABASE_DESIGN.md](DATABASE_DESIGN.md) §3.5, [SECURITY_PLAN.md](SECURITY_PLAN.md) §1, [API_CONTRACT.md](API_CONTRACT.md) §3.
- **Technical Design**: `admin_sessions` uses `id UUID PK` internally and stores `token_hash CHAR(64) NOT NULL UNIQUE = HMAC-SHA256(SESSION_HMAC_KEY, rawToken)`. Raw tokens exist only in `HttpOnly; SameSite=Lax; Path=/api/v1; Secure` cookies, rotate on login/privilege change, enforce 30-min idle / 12-hour absolute expiry, and revoke immediately on logout/disable.
- **Remaining Limitations**: Runtime verification pending Phase 1 security acceptance gate.
- **Verification Method**: Assert DB `token_hash` != cookie value, raw token absent from logs, and immediate `401` after logout.

### Blocker 7 — Database Validation
- **Status**: **Corrected**
- **Original Issue**: Missing DB checks for QR target-type matching, safe `custom_path`, condition target compatibility, scalar finiteness, JSON array structure, same-floor edges, core/landing membership, and accessibility consistency.
- **Exact Document(s) Updated**: [DATABASE_DESIGN.md](DATABASE_DESIGN.md) §1, §3.1–3.4, [DATA_MIGRATION_PLAN.md](DATA_MIGRATION_PLAN.md) §2–3, [TESTING_PLAN.md](TESTING_PLAN.md) §2.1–2.4.
- **Technical Design**: Separated DB constraints (`isfinite()`, `CHECK`s for canonical edge ID, QR type-to-column + `custom_path` regex, condition-type compatibility, same-floor `corridor`/`door` edges, `vertical_core_landings` composite FKs, `is_accessible ↔ accessibility_status` consistency, top-level JSONB array checks) from application Zod validation (recursive nested `[x, z]` finiteness, endpoint-inclusive `via` plausibility, raster magic-byte/dimension checks).
- **Remaining Limitations**: Migration execution pending Phase 1.
- **Verification Method**: Negative constraint tests in `TESTING_PLAN.md`.

### Blocker 8 — RBAC Consistency
- **Status**: **Corrected**
- **Original Issue**: `API_CONTRACT.md`, `FEATURE_INTEGRATION_MATRIX.md`, and `SECURITY_PLAN.md` disagreed on whether `facilities_ops` could modify room availability vs. room metadata.
- **Exact Document(s) Updated**: [SECURITY_PLAN.md](SECURITY_PLAN.md) §2, [API_CONTRACT.md](API_CONTRACT.md) §3, [FEATURE_INTEGRATION_MATRIX.md](FEATURE_INTEGRATION_MATRIX.md) §3.
- **Technical Design**: Split room metadata editing (`PATCH /api/v1/admin/rooms/:id`: `campus_editor`, `super_admin`) from room availability management (`PATCH /api/v1/admin/rooms/:id/availability`: `facilities_ops`, `campus_editor`, `super_admin`) and aligned all 10 capabilities across all three documents.
- **Remaining Limitations**: Runtime enforcement pending Phase 1 security acceptance gate.
- **Verification Method**: Exhaustive role × endpoint authorization matrix test suite.

---

## 2. Explicit Phase 1 Readiness Decision

**DECISION: READY FOR MILESTONE 1 (Database & Import).**

All eight critical blockers from [CODEX_PHASE_0_1_REVIEW.md](CODEX_PHASE_0_1_REVIEW.md) are **Corrected** at the architecture and specification level, with physical route validation and permanent graph admin editing appropriately **Deferred with justification** to their dedicated post-import milestones. Implementation has not begun; Phase 1 (PostgreSQL schema, Prisma migrations, and idempotent `campus.json` importer) is ready to start upon approval.


