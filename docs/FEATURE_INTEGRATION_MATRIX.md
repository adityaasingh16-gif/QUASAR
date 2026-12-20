# QUASAR 5.0 — Feature Integration Matrix (Phase 0.3 Corrected)

## 1. Legacy ID & Deep-Link Compatibility Sequence

Before retiring `campusData.ts` and `wayfinding.ts`:
1. Seed a complete `room_aliases` (`kind = 'legacy_id'`) manifest covering every room ID in `campusData.ts` (`room-entrance` → `ent@0`, `room-001` → `F0-001`, `room-exam-section` → `F0-003`, `room-principal` → `F0-010`, `room-first-aid` → `F0-018`, `room-canteen` → `F0-006-B`, `room-113` → `F1-113`, `room-216` → `F2-216`, `room-411-412` → `F4-411&412`, etc.).
2. `App.tsx`, `QrAndMobilePage.tsx`, and `NavigationPage.tsx` resolve `?room=`, `#room=`, `#q=`, and `#atlas-to=` through `GET /api/v1/qr/resolve/:code`.
3. `LandingPage.tsx` replaces `CAMPUS_ROOMS.length`, `FLOORS`, and `HIGHLIGHT_FACILITIES` with `GET /api/v1/campus/overview`.

---

## 2. Existing Application Workspaces (1–16)

| # | Workspace | DB Tables | API Endpoint & Exact Consumer | Payload & Integration Notes |
|---|---|---|---|---|
| 1 | Landing page & overview | `campuses`, `floors`, `announcements`, `rooms` | `GET /api/v1/campus/overview`, `GET /api/v1/announcements` → `LandingPage.tsx` | Supplies `roomCount: 160`, `floorCount: 7`, `floors[]`, `highlights[]` (canonical IDs), active announcements. |
| 2 | 3D campus viewer | `campuses`, `floors`, `rooms`, `vertical_cores`, `media_assets` | `GET /api/v1/map/bundle`, `GET /api/v1/floors/:level/geometry` → `Interactive3DCampusPage.tsx`, `VppAtlasMap.tsx`, `app.ts` | `/map/bundle` supplies `shell`, `solar`, `entry`, `cores` (`stairs`, `lifts`, `msStair`, `ms`), and floor index. |
| 3 | Seven-floor explorer | `floors`, `rooms`, `media_assets`, `floor_asset_variants` | `GET /api/v1/floors/:level/geometry`, `GET /api/v1/assets/:key` → `FloorExplorerPage.tsx`, `VppAtlasMap.tsx` | Loads `circulation`, `walls`, `notes`, `rooms`, and nullable `underlay.url` + `underlay.corners`. URL exists only after an approved canonical variant is selected for that floor. |
| 4 | Directory & search | `rooms`, `room_aliases`, `departments`, `event_venues` | `GET /api/v1/rooms?includeEvents=true` → `DirectoryPage.tsx`, `SearchFinderModal.tsx` | Paginated unified search across permanent rooms + active event venues with `availability_status`. |
| 5 | Room detail info | `rooms`, `room_aliases`, `qr_identities`, `temporary_conditions` | `GET /api/v1/rooms/:id` → `app.ts` (`showInfo`), `DirectoryPage.tsx` | Exposes `availability_status`, `verification_status`, `department_raw`, `note`, active conditions. |
| 6 | Route planner & nav | `nav_nodes`, `nav_edges`, `vertical_cores`, `temporary_conditions`, `event_nav_*` | `POST /api/v1/routes/compute` → `NavigationPage.tsx` → `<VppAtlasMap computedRoute={route} />` | **One** backend `RouteResponse` drives both sidebar steps and `app.ts` `drawRoute()`. |
| 7 | QR generation & scan | `qr_identities`, `rooms`, `event_venues`, `analytics_events` | `GET /api/v1/qr/resolve/:code`, `POST /api/v1/analytics/events` → `QrAndMobilePage.tsx` | Supports `room`, `entrance`, `event_venue`, `custom` targets; handles `410` revocation/expiry. |
| 8 | QR / mobile deep links | `qr_identities`, `room_aliases` | `GET /api/v1/qr/resolve/:code` → `App.tsx`, `NavigationPage.tsx`, `app.ts` | Unifies `?room=`, `#room=`, `#q=`, `#atlas-to=` and legacy `room-*` IDs. |
| 9 | Campus identity & branding | `brand_configs`, `departments` | `GET /api/v1/identity/config` → `IdentitySystemPage.tsx`, `BrandAssets.tsx` | Supplies approved palette, typography, department marks; `BrandAssets.tsx` decouples from `campusData.ts`. |
| 10 | Signage studio | `signage_templates`, `signage_placements`, `rooms`, `qr_identities` | `GET /api/v1/identity/config`, `GET /api/v1/rooms/:id` → `IdentitySystemPage.tsx` | Room plaques pull live room name, `availability_status`, QR code; SVG export stays client-side. |
| 11 | Department & facility info | `departments`, `rooms`, `vertical_cores` | `GET /api/v1/rooms`, `GET /api/v1/identity/config` → `DirectoryPage.tsx`, `IdentitySystemPage.tsx` | Preserves `department_raw` alongside mapped `department_id`. |
| 12 | Accessibility settings & info | `nav_edges`, `vertical_cores`, `temporary_conditions` | `POST /api/v1/routes/compute`, `GET /api/v1/conditions/active` → `NavigationPage.tsx` | Returns `verified_accessible` / `traced_unverified` / `not_accessible` + specific warnings. |
| 13 | Research & user personas | `research_observations`, `visitor_profiles` | `GET /api/v1/visitors/profiles`, `POST /api/v1/research/observations` → `IdentitySystemPage.tsx` | Persists observations to PostgreSQL (rate-limited, sanitized). |
| 14 | Visitor journeys & orientation | `visitor_profiles` | `GET /api/v1/visitors/profiles` → `IdentitySystemPage.tsx`, `LandingPage.tsx` | Role-specific journeys (fresher, parent, visitor, event attendee). |
| 15 | Prototype testing & feedback | `usability_test_sessions` | `POST /api/v1/research/usability-tests` → `IdentitySystemPage.tsx` | Anonymous `participantCode` sessions persisted to PostgreSQL. |
| 16 | Rollout & pitch info | None | Static frontend content in `IdentitySystemPage.tsx` | Intentionally static presentation content. |

---

## 3. Planned Operational Capabilities (17–22 — Aligned to Blocker 8 RBAC Matrix)

| # | Planned Capability | DB Tables | API Endpoints | Exact Allowed Write Roles |
|---|---|---|---|---|
| 17 | Administrator dashboard | `admin_users`, `admin_sessions`, `audit_logs`, `data_revisions` | `/api/v1/auth/*`, `/api/v1/admin/users`, `/api/v1/admin/audit-logs` | `super_admin` (`viewer` read-only on audit/analytics) |
| 18 | Campus event & fest mgmt | `events`, `event_manager_assignments`, `event_venues`, `event_nav_nodes`, `event_nav_edges`, `event_qr_identities` | `GET /api/v1/events*`, `POST/PATCH /api/v1/admin/events*` | Owner/active assignment for that event; `super_admin` override |
| 19 | Temporary venue & route mgmt | `temporary_conditions`, `outbox_events`, `event_manager_assignments` | `GET /api/v1/conditions/active`, `POST/PATCH /api/v1/admin/conditions*` | `facilities_ops` for campus; event owner/active assignment for event targets; `super_admin` |
| 20 | Campus announcements | `announcements`, `event_manager_assignments` | `GET /api/v1/announcements`, `POST/PATCH /api/v1/admin/announcements*` | `campus_editor` for campus; event owner/active assignment for event notice; `super_admin` |
| 21 | Operational analytics | `analytics_events` | `POST /api/v1/analytics/events`, `GET /api/v1/admin/analytics/summary` | Public write (allowlisted) / `super_admin`, `campus_editor`, `viewer` read |
| 22 | Facility & room availability | `rooms.availability_status`, `vertical_cores.operational_status` | `PATCH /api/v1/admin/rooms/:id/availability`, `PATCH /api/v1/admin/cores/:id/status` | Room availability: `facilities_ops`, `campus_editor`, `super_admin`; Core status: `facilities_ops`, `super_admin` |

## Phase 0.4 application coverage alignment

All event-owned operational modules (events, venues, event graph, event conditions, event QR identities and event announcements) require the same stored-resource ownership check and approved mutation procedure. The app service role is read-only except named procedures; endpoints must not bypass revision/audit/outbox atomicity. Static identity/branding/signage/pitch/research presentation content stays frontend-owned unless it has a concrete editing, search, availability or reporting requirement. Temporary condition updates and event lifecycle use the one-second worker/query-time effectiveness policy documented in `ROUTE_UPDATE_DESIGN.md`.
