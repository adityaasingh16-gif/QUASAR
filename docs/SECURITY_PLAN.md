# QUASAR 5.0 — Security & Compliance Plan (Phase 0.3 Corrected)

## 1. Hashed Session Tokens, Rotation & CSRF (Blocker 6 Resolution)

- **Opaque Token Generation & Hashed Storage**:
  - On `POST /api/v1/auth/login`, the server generates a `32-byte` (`256-bit`) cryptographically random bearer token (`rawToken = crypto.randomBytes(32).toString('base64url')`).
  - **Database Storage**: PostgreSQL `admin_sessions` stores an internal `id UUID`, `token_key_id`, and `token_hash CHAR(64)`, uniquely constrained on `(token_key_id, token_hash)`. Store `HMAC-SHA256(key[token_key_id], rawToken)` only. **The raw bearer token is NEVER stored in PostgreSQL or written to logs.**
  - **Cookie Settings**: `quasar_sid=<rawToken>; HttpOnly; SameSite=Lax; Path=/api/v1; Secure` (`Secure` omitted only in `NODE_ENV=development` on `http://localhost`).
  - **Lookup and key rotation**: On each authenticated request, compute candidate HMACs for the configured current and previous key IDs and query by `(token_key_id, token_hash)`, while enforcing `revoked_at IS NULL`, absolute expiry, idle expiry, and enabled user status. Issue new sessions only with the current key. When a previous-key session is successfully presented, rotate the bearer and CSRF tokens and revoke the old row atomically (or re-HMAC only under a documented secure process); remove a previous key only after all sessions using it have expired/revoked. Never persist or log raw tokens. Key IDs are non-secret; key material comes from the secret manager/environment and is not stored in the database.
  - **Expiry & Rotation**: `30-minute` sliding idle timeout (`idle_expires_at`), `12-hour` absolute maximum (`expires_at`). Session token + CSRF token are rotated on login and privilege/password change (old `admin_sessions` row revoked, new row issued).
  - **Logout & Revocation**: `POST /api/v1/auth/logout`, password reset, or disabling an admin user sets `revoked_at = now()` on the session(s) immediately and clears `quasar_sid` and `quasar_csrf`.
- **CSRF Protection**: `quasar_csrf` readable cookie bound to `admin_sessions.csrf_token_hash`; every state-changing cookie-authenticated request (`POST`, `PUT`, `PATCH`, `DELETE`, including `/auth/logout` and `/admin/assets`) requires `X-CSRF-Token` matching `csrf_token_hash` AND `Origin`/`Referer` matching `CORS_ALLOWED_ORIGINS`.

---

## 2. Authoritative RBAC Permission Matrix (Blocker 8 Resolution)

This matrix is the **single source of truth** shared identically by `API_CONTRACT.md` and `FEATURE_INTEGRATION_MATRIX.md`. Default policy is **deny** (`403 FORBIDDEN`).

| # | Capability | `super_admin` | `campus_editor` | `event_manager` | `facilities_ops` | `viewer` |
|---|---|---|---|---|---|---|
| 1 | **Room metadata editing** (`name`, `aliases`, `is_visitor_visible`, `verification_status`) | RW | RW | — | — | R |
| 2 | **Room availability management** (`availability_status`: `open`/`restricted`/`closed`/`maintenance`) | RW | RW | — | RW | R |
| 3 | **Facility operational status** (`vertical_cores.operational_status`: `L1`, `L2`, `S1..S3`) | RW | — | — | RW | R |
| 4 | **Event management** (`events`, `event_manager_assignments`, `event_venues`, `event_nav_nodes`, `event_nav_edges`) | RW | R | RW (owned/assigned events only) | R | R |
| 5 | **Navigation restrictions** (`temporary_conditions`: closures, outages, diversions) | RW | — | RW (active assignment only) | RW | R |
| 6 | **QR management** (`qr_identities` create/revoke) | RW | RW | RW (active assignment only for event targets) | — | R |
| 7 | **User management** (`admin_users` create/role/disable) | RW | — | — | — | — |
| 8 | **Branding & signage** (`brand_configs`, `signage_templates`, `media_assets`) | RW | RW | — | — | R |
| 9 | **Audit-log & analytics access** (`audit_logs`, `analytics_events` summary) | R | R (analytics only) | — | — | R (read-only) |
| 10 | **Announcements** (`announcements` create/publish) | RW | RW | RW (active assignment only for event notices) | — | R |

---

## 3. Bootstrap, CORS, Rate Limits, Uploads & Retention

- **First-Admin Bootstrap & Recovery**: `npm run admin:bootstrap` reads `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` (min 14 chars), hashes with `argon2id` (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`), and aborts if a `super_admin` exists. `5` failed logins lock the account for `15 min` (generic `401`). Out-of-band `super_admin` password reset revokes all active sessions.
- **Credentialed CORS & Rate Limits**: Exact normalized origins from `CORS_ALLOWED_ORIGINS` (`credentials: true`); `app.set('trust proxy', env.TRUST_PROXY_HOPS)`. Rate limits (`auth/login`: `10 / 15m`; `routes/compute`: `120 / m`; `research/*` & `analytics`: `30 / m`) are per-process in single-instance mode (or PostgreSQL-backed if scaled).
- **Uploads**: Raster-only (`image/jpeg`, `image/png`, max `5 MB`, max `4096×4096`), magic-byte + `sharp` decode/re-encode (strips EXIF), stored outside web root, `X-Content-Type-Options: nosniff`.
- **Audit & Privacy Retention**: `audit_logs` is **runtime append-only** (`REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM the API role`; an isolated retention principal performs reviewed retention operations). `research_observations`, `usability_test_sessions`, and `analytics_events` carry a `180-day` retention purge policy; `sessionTag` / `participantCode` must contain no PII and support deletion on request. No raw client IPs stored.
- **TLS, Key Rotation & Backups**: `sslmode=require` in production; dual-key verification is keyed by explicit `token_key_id` and follows the rotation policy above. Daily encrypted off-host `pg_dump`, **RPO ≤ 24h**, **RTO ≤ 2h**, verified by quarterly `pg_restore` drills, including restore of media references and secrets/configuration recovery procedures. No successful recovery drill is claimed until executed.

## Phase 0.4 event assignment enforcement

Event access is default-deny. `events.owner_admin_id` is the current owner; `event_manager_assignments` holds additional active/revoked assignments. Bootstrap starts with a super-admin; event creation sets creator as owner, only super-admin reassigns ownership, and an owner can manage assignments. The common authorization service resolves the event through the actual stored resource, then checks active user, super-admin override, owner identity or active assignment. It never authorizes from a client-supplied event ID alone. Cross-event and unassigned-manager access returns 404; role failures without resource disclosure return 403. Tests cover assigned, unassigned, cross-event nested resource, inactive assignment, reassignment and super-admin.

The service DB role has no direct DML on event/domain/revision/audit/outbox data and no broad table-level `SELECT` on `admin_users` (only column-level `SELECT (id, role, is_active)` or a non-credential view; `ALTER DEFAULT PRIVILEGES` revokes default access). All grants are applied after all tables exist, including `admin_sessions` and `floor_asset_*`. It can execute only approved mutation procedures. Actor identity is taken from the authenticated server session, not user input. All procedures atomically write domain, revision, audit and outbox state. Owners are NOLOGIN and least privilege; SECURITY DEFINER routines use schema-qualified objects, fixed search paths, no dynamic SQL, and explicit PUBLIC revocations.

Lifecycle polling is one second with bounded batches. Under a healthy worker with no backlog, target maximum boundary-to-notification latency is two seconds; worker/database outage or backlog removes that bound and triggers an operational alert. Route queries apply effective-time predicates immediately, and clients revalidate at scheduled boundaries.

Canonical image choices stay NULL until a review record with both SHA-256 values, visual and registration results, reviewer, timestamp, rationale and evidence reference is approved. No file-size heuristic is allowed.
