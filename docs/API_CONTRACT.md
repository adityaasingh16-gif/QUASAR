# QUASAR 5.0 — Versioned REST & SSE API Contract (`/api/v1`, Phase 0.3 Corrected)

## 1. Conventions, Pagination, Cache Validators & Error Envelope

- **Base Path**: `/api/v1`
- **Standard Error Envelope**: `{ "error": { "code": "...", "message": "...", "correlationId": "req-...", "details": [] } }`
- **Error Codes**: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 VERSION_CONFLICT` (`If-Match`), `410 EVENT_EXPIRED` / `410 QR_REVOKED`, `422 UNPROCESSABLE_ROUTE`, `429 RATE_LIMITED`, `500 INTERNAL_ERROR`.
- **Pagination & Cache Validators**: `?page=1&limit=50` (max `100`) with deterministic `ORDER BY`. Public `GET` responses include `ETag: W/"<domain>-<revision>"` and `X-Campus-Revision`.

---

## 2. Public Read-Only & Telemetry Endpoints

| Method | Endpoint | Purpose & Contract |
|---|---|---|
| `GET` | `/api/v1/health` | Minimal liveness/readiness (`{ status: 'ok', db: 'connected' }`). |
| `GET` | `/api/v1/revisions` | Current revisions for all 8 domains + gap-safe `safeCursor` (`0` if empty). |
| `GET` | `/api/v1/campus/overview` | Campus metadata, 7 floor summaries, active announcements, facility availability, canonical highlight IDs. |
| `GET` | `/api/v1/map/bundle` | `{ campus: { pxPerMetre, floorHeight, entry: { steps, ramp }, shell, solar }, cores: { stairs, lifts, msStair, ms }, floors: [{ level, shortCode, name, underlayUrl: string|null, underlayCorners }] }`. Underlay URL is present only for an approved canonical floor variant. |
| `GET` | `/api/v1/floors` | List all 7 floors with metadata, registration accuracy, and underlay URLs. |
| `GET` | `/api/v1/floors/:level/geometry` | `{ floor: { level, name, circulation, walls, notes, underlay: { url|null, corners }, registration }, rooms: [...] }` (`ETag` + compressed). An underlay URL is served only from an approved canonical variant for that floor; pending variants are not served as canonical. |
| `GET` | `/api/v1/rooms` | Paginated unified search (`q`, `floor`, `category`, `wing`, `status`, `availability`, `includeEvents=true`, `eventId?`). Filters effective events (`status IN ('scheduled','active') AND starts_at <= now() AND ends_at > now()`). |
| `GET` | `/api/v1/rooms/:id` | Full room detail, aliases, QR code, `availability_status`, `verification_status`, active `temporary_conditions`. |
| `POST` | `/api/v1/routes/compute` | **Authoritative route engine** (`REPEATABLE READ` snapshot). Body: `{ fromNodeId, toTargetId, targetType?: 'room'\|'event_venue', accessible, eventId? }`. Returns `{ routeId, algorithmVersion: 'v1', revisions: { navigation, conditions, events }, metres, accessible, accessibilityStatus, warnings, floorsTraversed, nodes, steps, appliedConditions }`. |
| `GET` | `/api/v1/qr/resolve/:code` | Resolves QR short code, canonical room ID, or legacy ID to `{ targetType, canonicalId, floor, deepLinkUrl, isActive }`. Returns `410` if revoked or event expired. |
| `GET` | `/api/v1/announcements` | Active published announcements (`audience`, `floor`, `eventId`, `starts_at <= now() < ends_at`). |
| `GET` | `/api/v1/events` | Paginated events (`activeOnly=true` filters `status IN ('scheduled','active') AND starts_at <= now() AND ends_at > now()`). |
| `GET` | `/api/v1/events/:slug` | Event details, schedules, and `event_venues`. Returns `410 EVENT_EXPIRED` if ended/cancelled. |
| `GET` | `/api/v1/conditions/active` | Effective conditions (`status IN ('scheduled','active') AND effective_start <= now() AND effective_end > now()`). |
| `GET` | `/api/v1/visitors/profiles` | Visitor & fresher orientation profiles and journeys. |
| `GET` | `/api/v1/identity/config` | Approved brand palette, departments, signage templates. |
| `POST` | `/api/v1/research/observations` | Rate-limited observation submission (sanitized, no PII). |
| `POST` | `/api/v1/research/usability-tests` | Rate-limited anonymous usability test submission. |
| `POST` | `/api/v1/analytics/events` | Rate-limited allowlisted telemetry (`meta_json` Zod-allowlisted). |
| `GET` | `/api/v1/assets/:key` | Serve managed overlay/media files (`X-Content-Type-Options: nosniff`, `ETag`). |
| `GET` | `/api/v1/events/stream` | Durable outbox SSE replay (`Last-Event-ID` / `?sinceEventId=`) using the committed serialized-counter ID and retained high-water mark; `reset_required` if cursor predates retention. Notifications are wake-up hints only. |

---

## 3. Auth, CSRF & Protected Admin Endpoints (Aligned to Blocker 8 RBAC Matrix)

All state-changing `/api/v1/auth/logout` and `/api/v1/admin/*` endpoints require `quasar_sid` cookie + `X-CSRF-Token` + `Origin` check. All `PUT`/`PATCH` endpoints require `If-Match: "<version>"` returning `409 VERSION_CONFLICT` on mismatch.

| Method | Endpoint | Allowed Roles (Exact Matrix Match) | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Public (rate-limited) | Verify Argon2id, issue hashed `admin_sessions` + `quasar_sid` + `quasar_csrf` |
| `POST` | `/api/v1/auth/logout` | Any authenticated | Revoke session (`revoked_at = now()`) + clear cookies |
| `GET` | `/api/v1/auth/me` | Any authenticated | Current admin profile & permissions |
| `PATCH` | `/api/v1/admin/rooms/:id` | `campus_editor`, `super_admin` | Edit room metadata (`name`, `aliases`, `is_visitor_visible`, `verification_status`; sets `edited_by_admin=true`) |
| `PATCH` | `/api/v1/admin/rooms/:id/availability` | `facilities_ops`, `campus_editor`, `super_admin` | Update `rooms.availability_status` (`open`/`restricted`/`closed`/`maintenance`) |
| `PATCH` | `/api/v1/admin/cores/:id/status` | `facilities_ops`, `super_admin` | Toggle `vertical_cores.operational_status` (`L1`, `L2`, `S1..S3`) |
| `POST` / `PATCH` | `/api/v1/admin/conditions` / `/:id` | `facilities_ops` for campus conditions; assigned event owner/manager or `super_admin` for event conditions | Resolve stored target to event; cross-event/unassigned returns 404; named procedure writes atomically |
| `POST` / `PATCH` | `/api/v1/admin/events` / `/:id` | Active `event_manager` creating own event; owner/active assignment or `super_admin` for existing event | Stored resource ownership check; only super-admin reassigns owner; cross-event returns 404 |
| `POST` / `PATCH` | `/api/v1/admin/qr` / `/:id/revoke` | `campus_editor` for campus QR; assigned event owner/manager or `super_admin` for event QR | Resolve stored QR target and event; cross-event/unassigned returns 404 |
| `POST` / `PATCH` | `/api/v1/admin/announcements` / `/:id` | `campus_editor` for campus notices; assigned event owner/manager or `super_admin` for event notices | Stored event relation enforced; cross-event/unassigned returns 404 |
| `PUT` | `/api/v1/admin/identity/config` | `campus_editor`, `super_admin` | Publish brand/signage config |
| `POST` | `/api/v1/admin/assets` | `campus_editor`, `super_admin` | Upload validated JPEG/PNG asset |
| `GET` | `/api/v1/admin/audit-logs` | `super_admin`, `viewer` | Paginated read-only audit log query |
| `GET` | `/api/v1/admin/analytics/summary` | `super_admin`, `campus_editor`, `viewer` | Read-only aggregated analytics |
| `POST` / `PATCH` | `/api/v1/admin/users` / `/:id` | `super_admin` | Create admin user, assign role, disable & revoke sessions |

**Phase 1 scope:** Seed permanent `nav_nodes`/`nav_edges`, floors, departments, and visitor profiles as read-only baseline data. Until a later named phase adds reviewed editing workflows, no public mutation endpoints are defined for permanent route geometry.

## Phase 0.4 event ownership and mutation requirements

For every admin mutation, the handler derives actor ID from the verified session and calls a named database procedure; the request body cannot choose the actor. Event resources use the event ID loaded from the stored target row. Event manager authorization requires current owner or active assignment to that event; inactive or unassigned managers receive the same `404 NOT_FOUND` response used for a cross-event nested ID. Active super-admin override is allowed and audited. Owners may assign/revoke event managers; only super-admin may reassign event ownership. This check covers events, venues, event graph nodes/edges, event conditions, event QR identities and event announcements. Nested resource updates must verify both the resource ID and event relation within the procedure transaction.

Every procedure uses expected version/`If-Match`; conflict returns `409`. The same transaction writes domain state, audit, revision and outbox event. Direct app DML and direct append-function execution are denied. This addendum supersedes role-wide event-manager writes elsewhere in the Phase 0.3 contract; endpoint-specific mapping and negative authorization tests are required before implementation.
