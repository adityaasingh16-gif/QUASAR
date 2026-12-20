# Phase 4 Implementation Report — Authentication, Authorization & Admin Security

**Status:** **IMPLEMENTED OFFLINE (Pending Live PostgreSQL 16 Execution & Browser Acceptance)**  
**Phase 5:** Not started.  
**Database Safety:** Additive SQL migration only; no database was reset, destroyed, or connected to during this session. `quasar_phase04_validation` / `quasar_q04` remain untouched.

---

## 1. Current State & Identified Blockers (Before Implementation)

- `backend/prisma/application-migrations/` contained only the 15 Phase 1 baseline campus tables in schema `quasar`.
- `backend/src/app.ts` exposed only public read-only campus endpoints and `POST /api/v1/routes/compute`.
- No authentication, session, CSRF, Origin, RBAC, admin mutation routes, bootstrap script, or Q04 `SECURITY DEFINER` procedures existed in `quasar`.
- Earlier Phase 4 continuation reports deferred security implementation due to session restrictions.

---

## 2. Files Added / Modified

- **Additive SQL Migration:** `backend/prisma/application-migrations/202612200001_phase4_admin_security/migration.sql`
  - Non-destructively adds `availability`, `is_visitor_visible`, `version`, and `edited_by_admin` to `quasar.rooms`, and `version` to `quasar.floors`.
  - Creates `admin_users`, `admin_sessions`, `data_revisions` (seeded with all 8 Q04 domains), `audit_logs`, `outbox_state`, `outbox_events`, `floor_asset_reviews` (referencing Phase 1 `floor_asset_variants(floor_id, variant)`), and `floor_asset_selections` (kept unseeded).
- **Q04 Security Procedures & Grants:** `backend/database/security/07_phase4_security.sql`
  - Creates dedicated `NOLOGIN` owners `quasar_outbox_owner` and `quasar_mutation_owner`.
  - Implements `SECURITY DEFINER` procedures with fixed `search_path = pg_catalog, quasar, pg_temp`, schema-qualified objects, and explicit `PUBLIC` revocations:
    - Internal: `append_outbox_batch(jsonb)` (`quasar_outbox_owner`), `record_mutation(...)` (`quasar_mutation_owner`).
    - Auth/Session: `auth_lookup_login`, `auth_record_login_failure`, `auth_create_session`, `auth_touch_session`, `auth_revoke_session`.
    - Domain mutations: `set_room_availability`, `update_room_metadata`, `update_admin_user_access`, `record_floor_asset_review`.
  - Denies table-wide `SELECT` on `quasar.admin_users` to `quasar_app` (column-level non-credential `SELECT` only; `password_hash` accessible only via `auth_lookup_login`).
- **Backend Security Primitives:**
  - `backend/src/security/password.ts` (Node 24 built-in memory-hard `scrypt`, `N=16384, r=8, p=1`, constant-time `timingSafeEqual`, min 14 chars, dummy hash equalization). *Note: chosen to avoid adding external native dependencies offline; swappable to `argon2id` if desired.*
  - `backend/src/security/tokens.ts` (256-bit opaque tokens, keyed HMAC-SHA256 digests, current/previous `token_key_id` rotation, `HttpOnly; SameSite=Lax; Path=/api/v1; Secure` cookies, origin normalization).
  - `backend/src/security/rbac.ts` (authoritative 5-role default-deny permission matrix).
- **Services & PostgreSQL Adapters:**
  - `backend/src/services/auth.ts` (`AuthService`: login rate limit, 5-failure 15-min lockout, generic `401`, idle/absolute expiry, previous-key atomic rotation, CSRF verification, logout revocation).
  - `backend/src/services/admin.ts` (`AdminService`: `If-Match` optimistic locking, RBAC checks, room metadata/availability, audit logs, revisions, user access updates, floor asset reviews).
  - `backend/src/db/phase4-pg.ts` (strictly calls `quasar.*` `SECURITY DEFINER` procedures; zero direct table DML).
- **HTTP Integration & Bootstrap:**
  - `backend/src/app.ts` (mounts `/auth/*` and `/admin/*` only when `phase4` options are provided; exact-origin credentialed CORS; `X-Content-Type-Options: nosniff`; preserves all public read-only routes untouched).
  - `backend/src/server.ts` (enables Phase 4 routes when `SESSION_HMAC_KEY` is configured).
  - `backend/scripts/bootstrap-admin.ts` (env-driven first `super_admin` CLI; aborts if any `super_admin` already exists).
- **Tests:** `backend/test/phase4-auth-admin.test.ts` (9 functional and defensive security tests).

---

## 3. Verification Executed (Actual Output)

- `backend`: `npm run typecheck` (`tsc --noEmit`) — **Passed (exit code 0)**.
- `backend`: `npm test` (`tsx --test test/*.test.mjs test/*.test.ts`) — **32/32 passed, 0 failed** (`10,995.76 ms`), including all 9 new Phase 4 tests:
  1. Password hashing minimum length & constant-time verification.
  2. Public read-only endpoints remain accessible unauthenticated + `nosniff` header.
  3. Login stores HMAC digests only, sets `HttpOnly; SameSite=Lax; Path=/api/v1; Secure`, never leaks secrets.
  4. Account lockout after 5 failures (`401 Invalid credentials`) & immediate logout revocation (`401`).
  5. CSRF token + exact `Origin` enforcement (`403`), spoofed body actor ignored, atomic audit+revision+outbox write, stale `If-Match` (`409`).
  6. Exhaustive RBAC matrix across all 5 roles + disabling a user immediately revokes active sessions.
  7. Previous-key session rotates to current key and revokes old row.
  8. Login rate limiter returns `429`.
  9. Floor asset review rejects `approved` without `pass`/`pass` and leaves selections unset.

---

## 4. Remaining Phase 4 Acceptance Criteria (Live Environment)

1. Apply `backend/prisma/application-migrations/202612200001_phase4_admin_security/migration.sql` as `quasar_owner` (`--single-transaction -v ON_ERROR_STOP=1`) to `quasar_dev` and reconcile Prisma migration history.
2. Apply `backend/database/security/07_phase4_security.sql` as `-U postgres` on `quasar_dev` and verify role/grant denials (`quasar_app_login` cannot DML tables, cannot `SELECT password_hash`, cannot execute `append_outbox_batch`/`record_mutation`).
3. Provision first `super_admin` via `backend/scripts/bootstrap-admin.ts` using secret env vars.
4. Run live PostgreSQL 16 integration tests for commit, rollback, concurrent `outbox_state` lock, and stale `If-Match` (`409`).
5. Complete live browser acceptance for the read-only `CampusReviewPage` and (when built) any admin UI.
6. Human floor-image visual review and physical route validation remain open separate gates.
