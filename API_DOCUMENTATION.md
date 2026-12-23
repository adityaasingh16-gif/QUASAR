# QUASAR Campus Wayfinding – API Documentation

All routes are mounted under `/api/v1` in `backend/src/app.ts`.

## Core Campus & Navigation Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Database connectivity check (`{"status":"ok","db":"connected"}`) |
| `GET` | `/api/v1/campus/overview` | Campus ID, room count, floor count, floor summaries |
| `GET` | `/api/v1/buildings` | List campus buildings |
| `GET` | `/api/v1/buildings/:id` | Building details with floors |
| `GET` | `/api/v1/map/bundle` | Campus geometry, vertical cores (stairs/lifts/ms), floor metadata |
| `GET` | `/api/v1/navigation/graph` | Navigation nodes and edges |
| `GET` | `/api/v1/floors` | Ordered floor summaries |
| `GET` | `/api/v1/floors/:level/geometry` | Floor geometry, circulation, walls, notes, and rooms |
| `GET` | `/api/v1/rooms` | Paginated/filtered room directory (`q`, `floor`, `category`, `wing`, `status`, `page`, `limit`) |
| `GET` | `/api/v1/rooms/facets` | Distinct room categories |
| `GET` | `/api/v1/rooms/:id` | Single room metadata |
| `GET` | `/api/v1/unlocated-spaces` | Unlocated schedule spaces |
| `POST` | `/api/v1/routes/compute` | Compute route (`{ fromNodeId, toTargetId, accessible, targetType?, eventId? }`) |

## Phase 5 & Phase 6/7 Public Endpoints

- `GET /api/v1/events`, `GET /api/v1/events/:id`, `GET /api/v1/events/stream` (SSE)
- `GET /api/v1/conditions/active`, `GET /api/v1/announcements`
- `GET /api/v1/qr/resolve/:code`, `GET /api/v1/qr/identities`, `GET /api/v1/visitors/profiles`
- `POST /api/v1/research/observations`, `POST /api/v1/research/usability-tests`, `POST /api/v1/analytics/events` (rate-limited)

## Phase 4 Admin & Auth Endpoints (Enabled when `SESSION_HMAC_KEY` is set)

- `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`
- `PATCH /api/v1/admin/rooms/:id`, `PATCH /api/v1/admin/rooms/:id/availability`
- `GET /api/v1/admin/audit-logs`, `GET /api/v1/admin/revisions`, `GET /api/v1/admin/users`, `PATCH /api/v1/admin/users/:id`
- `GET /api/v1/admin/floor-assets`, `POST /api/v1/admin/floor-assets/reviews`
- Admin event, condition, announcement, QR, and analytics summary endpoints.
