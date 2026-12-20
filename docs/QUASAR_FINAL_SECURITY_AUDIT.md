# QUASAR 5.0 — Final Defensive Security Audit

**Audit Date:** 2026-12-20  
**Scope:** Authentication, RBAC/Authorization, PostgreSQL 16 Security, API Security, Configuration & Dependencies, and Security Test Coverage (`backend/`, `frontend/`, `quasar_dev` schema `quasar`).  
**Mode:** Initial read-only defensive code, configuration, dependency, and PostgreSQL privilege audit, followed by authorized M-01/M-02 code remediation and read-only post-remediation verification. No database grants or administrator records were modified.

---

## 1. Executive Summary & Domain Status

| Domain | Status | Summary |
|---|---|---|
| Phase 1 — Authentication | **PASS** | `scrypt` (`N=16384,r=8,p=1`) constant-time verification, 256-bit opaque tokens stored only as keyed HMAC-SHA256 digests (`token_key_id` rotation supported), `HttpOnly; SameSite=Lax; Path=/api/v1` session cookie, JS-readable `Path=/` CSRF cookie + exact `Origin` validation, 5-failure 15-minute DB lockout, 10-attempt/15-min rate limit. |
| Phase 2 — Authorization & RBAC | **PASS** | Server-side default-deny 5-role RBAC matrix (`rbac.ts`) enforced in `admin.ts`, `events-conditions.ts`, `phase6-7.ts`, and PostgreSQL `SECURITY DEFINER` procedures (`assert_event_manager`, role checks). |
| Phase 3 — Database Security | **PASS** | Live `quasar_dev` inspection confirmed `quasar_app_login` has `SELECT` only (no `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`), no `SELECT` on `admin_users.password_hash`, no `SUPERUSER`/`CREATEROLE`/`CREATEDB`/`BYPASSRLS`, and all 20 `SECURITY DEFINER` functions are owned by `quasar_owner` with `search_path=pg_catalog, quasar, pg_temp` and `PUBLIC` `EXECUTE` revoked. |
| Phase 4 — API Security | **PASS (M-01/M-02 Fixed)** | Parameterized Prisma/SQL queries (zero `$queryRawUnsafe`), `64kb`/`16kb` JSON body limits, `X-Content-Type-Options: nosniff`, `x-powered-by` disabled, sanitized 500 logging, and bounded per-IP rate limiting on public `POST` write endpoints (`M-01`). |
| Phase 5 — Configuration & Dependencies | **PASS** | `npm audit` reported **0 vulnerabilities** (`critical: 0, high: 0, moderate: 0, low: 0`) for both `backend` and `frontend`. `.env` excluded from Git; `SESSION_HMAC_KEY` (`>= 32` chars) and non-wildcard `CORS_ALLOWED_ORIGINS` set in `backend/.env`. |
| Phase 6 — Security Test Review | **PASS** | Backend `tsc --noEmit` (exit `0`), `npm test` (**47/47 passed**, including `rate-limit-security.test.ts`), Frontend `tsc --noEmit` (exit `0`), `tsx --test test/*.test.ts test/*.test.tsx` (**31/31 passed**), `vite build` (exit `0`). |
| Live Browser Admin Walkthrough & DB State | **PROVISIONED (Walkthrough Pending)** | Read-only check confirmed `QUASAR_APP_DATABASE_URL` targets `quasar_dev` (`quasar_app_login`, `quasar` schema) with **1 active `super_admin`** (operator-provisioned) and 3 inactive historical `super_admin` rows. Interactive browser walkthrough sign-off remains open. |

---

## 2. Detailed Findings (Classified by Severity)

### CRITICAL
*None identified.*

### HIGH
*None identified.*

### MEDIUM

#### M-01: Unauthenticated Public Write Endpoints Lack Rate Limiting — **FIXED**
- **Affected Files:** [backend/src/security/rate-limit.ts](file:///d:/Gaurav/HACKATHON%202026-2027/quasar%205.0/QUASAR5-Campus-Wayfinding-Project/backend/src/security/rate-limit.ts), [backend/src/app.ts](file:///d:/Gaurav/HACKATHON%202026-2027/quasar%205.0/QUASAR5-Campus-Wayfinding-Project/backend/src/app.ts)
- **Remediation:** Added `requirePublicWriteRateLimit` backed by `createBoundedRateLimiter` (`PUBLIC_WRITE_RATE_LIMIT_MAX = 60`, `PUBLIC_WRITE_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000`, `PUBLIC_WRITE_RATE_LIMIT_MAX_BUCKETS = 5000`) on `POST /api/v1/research/observations`, `POST /api/v1/research/usability-tests`, and `POST /api/v1/analytics/events`. Uses `req.socket?.remoteAddress || req.ip || 'unknown'` (ignoring spoofable `X-Forwarded-For`) and returns HTTP `429` with standard `{ error: { code: 'RATE_LIMITED', message, correlationId, details: [] } }`.
- **Verification:** `backend/test/rate-limit-security.test.ts` (`M-01: Public write endpoints allow normal traffic, return 429 when exceeded, and ignore spoofed X-Forwarded-For`) — **PASS**.

#### M-02: In-Memory Login Rate-Limit Map (`rateBuckets`) Is Unbounded & Single-Instance — **FIXED (Bounded & Pruned)**
- **Affected Files:** [backend/src/security/rate-limit.ts](file:///d:/Gaurav/HACKATHON%202026-2027/quasar%205.0/QUASAR5-Campus-Wayfinding-Project/backend/src/security/rate-limit.ts), [backend/src/services/auth.ts](file:///d:/Gaurav/HACKATHON%202026-2027/quasar%205.0/QUASAR5-Campus-Wayfinding-Project/backend/src/services/auth.ts)
- **Remediation:** Replaced the unbounded `Map` in `createAuthService` with `createBoundedRateLimiter` (`LOGIN_RATE_LIMIT_MAX_BUCKETS = 5000`), which prunes expired buckets when `size >= maxEntries` and fails closed (`429 RATE_LIMITED`) for new keys if all slots are active, never evicting active login rate-limit buckets. *(Note: multi-instance shared rate limiting remains out of scope for single-node modular monolith.)*
- **Verification:** `backend/test/rate-limit-security.test.ts` (`M-02` unit & `AuthService` tests) — **PASS**.

---

### LOW

#### L-01: `req.ip` Used Without Explicit `trust proxy` Configuration
- **Affected File:** [backend/src/app.ts](file:///d:/Gaurav/HACKATHON%202026-2027/quasar%205.0/QUASAR5-Campus-Wayfinding-Project/backend/src/app.ts#L112) & [backend/src/app.ts](file:///d:/Gaurav/HACKATHON%202026-2027/quasar%205.0/QUASAR5-Campus-Wayfinding-Project/backend/src/app.ts#L365)
- **Evidence:** `createApp` does not configure `app.set('trust proxy', ...)`, while `/auth/login` uses `req.ip || 'unknown'` for IP rate limiting.
- **Root Cause:** Default Express `trust proxy` is `false`.
- **Impact:** When deployed behind a reverse proxy (Nginx/Cloudflare/Vite), `req.ip` resolves to `127.0.0.1` or the proxy IP for all users, causing one user's 10 failed logins to rate-limit all users on that IP bucket.
- **Recommended Correction:** Deployment-dependent: do **not** enable `trust proxy` globally without a known trusted proxy topology. Configure `app.set('trust proxy', ...)` explicitly only when deploying behind a verified reverse proxy.
- **Verification Method:** Unit test with `X-Forwarded-For` and `trust proxy` enabled vs. disabled.

#### L-02: `POST /api/v1/auth/login` Does Not Enforce `requireOrigin`
- **Affected File:** [backend/src/app.ts](file:///d:/Gaurav/HACKATHON%202026-2027/quasar%205.0/QUASAR5-Campus-Wayfinding-Project/backend/src/app.ts#L358-L368)
- **Evidence:** `POST /auth/login` uses `jsonBody` (`application/json`) and exact-origin CORS, but does not call `requireOrigin(req)` (unlike `/auth/logout` and `/admin/*`).
- **Root Cause:** Login occurs before a session/CSRF cookie exists.
- **Impact:** Low — plain HTML `<form>` cross-site POSTs cannot set `Content-Type: application/json` (`express.json()` rejects non-JSON bodies), and credentialed CORS blocks cross-origin `fetch` reads. Remediation is **not urgently warranted** and is optional defense-in-depth.
- **Recommended Correction:** Optionally enforce `requireOrigin(req)` on `/auth/login` when `allowedOriginSet.size > 0` for defense-in-depth.
- **Verification Method:** Test `POST /auth/login` from a disallowed `Origin` -> `403`.

#### L-03: Legacy VPP ATLAS Renderer Uses `innerHTML` with Manual Escaping
- **Affected File:** [frontend/src/vppAtlas/app.ts](file:///d:/Gaurav/HACKATHON%202026-2027/quasar%205.0/QUASAR5-Campus-Wayfinding-Project/frontend/src/vppAtlas/app.ts#L20-L323)
- **Evidence:** `esc = (s: unknown) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))` escapes all dynamic room IDs/names/numbers before `innerHTML` insertion; no user-controlled or untrusted external input reaches unescaped `innerHTML` (no confirmed exploitable XSS issue).
- **Root Cause:** Preserved legacy Three.js overlay UI module.
- **Impact:** Low — `esc(...)` escapes HTML special characters for dynamic fields, and React components (`AdminDashboardPage`, `LandingPage`, etc.) use React JSX auto-escaping with zero `dangerouslySetInnerHTML`.
- **Recommended Correction:** Keep `esc()` coverage on any future template interpolations or migrate remaining `innerHTML` blocks to `textContent` / DOM builders during future cleanup.

---

### INFORMATIONAL

- **I-01 (Password KDF):** `backend/src/security/password.ts` uses Node 24 built-in memory-hard `scrypt` (`N=16384, r=8, p=1`) instead of `argon2id` (documented in `PHASE_4_IMPLEMENTATION_REPORT.md` to avoid native compilation dependencies). Verified constant-time comparison (`timingSafeEqual`) and 14-char minimum.
- **I-02 (Temporary 500 Diagnostics):** `backend/src/app.ts` logs sanitized JSON diagnostics (`http_internal_error`) on HTTP `500`, redacting DB URLs, Bearer tokens, and secret key-value pairs, and omitting stack traces when `NODE_ENV === 'production'`.
- **I-03 (PostgreSQL `quasar` Schema Privileges):** Verified live on `quasar_dev`: `37` tables owned by `quasar_owner`; `quasar_app` has `SELECT` only (with column-level `SELECT` on `admin_users` excluding `password_hash`); `PUBLIC` has `0` table privileges and `0` `EXECUTE` privileges on any function in `quasar`.
- **I-04 (Git & Secret Hygiene):** `.env` is excluded in both root `.gitignore` and `backend/.gitignore`; `git ls-files` shows only `frontend/.env.example`.

---

## 3. Verified Test & Audit Evidence

| Check | Command | Exit | Result |
|---|---|---|---|
| Backend TypeScript | `cd backend; npm run typecheck` | `0` | Clean |
| Backend Full Suite | `cd backend; npm test` | `0` | **47/47 passed** (`0` failed) |
| Frontend TypeScript | `cd frontend; npm run lint` | `0` | Clean |
| Frontend Test Suite | `cd frontend; .\node_modules\.bin\tsx.cmd --test test/*.test.ts test/*.test.tsx` | `0` | **31/31 passed** (`0` failed) |
| Frontend Production Build | `cd frontend; npm run build` | `0` | Built `2215` modules (`dist/`) |
| Git Diff Hygiene | `git diff --check` | `0` | Zero whitespace errors |
| Backend Dependency Audit | `cd backend; npm audit --json` | `0` | **0 vulnerabilities** |
| Frontend Dependency Audit | `cd frontend; npm audit --json` | `0` | **0 vulnerabilities** |
| Live PostgreSQL Security Query | `quasar_dev` (`quasar` schema) | `0` | 37 tables owned by `quasar_owner`; 20 `SECURITY DEFINER` functions with `search_path=pg_catalog, quasar, pg_temp`; `PUBLIC` execute = `false` on all functions; `quasar_app` `SELECT` only; `1` active + `3` inactive `super_admin` rows |

---

## 4. Remaining Risks & Post-Remediation Plan

1. **[COMPLETED — M-01 & M-02]** Bounded rate limiter (`backend/src/security/rate-limit.ts`) implemented for both login (`AuthService`) and public `POST` endpoints (`/research/observations`, `/research/usability-tests`, `/analytics/events`); **47/47** backend tests pass.
2. **[LOW — Deployment-Dependent / Optional]** `L-01` (`trust proxy` only if behind a known trusted reverse proxy), `L-02` (optional `requireOrigin` on `/auth/login`), and `L-03` (`vppAtlas/app.ts` `esc()` verified safe; no confirmed exploitable XSS).
3. **[OPERATIONAL]** Complete interactive `#admin` browser walkthrough against `quasar_dev` using the provisioned active `super_admin` account, plus human floor-image selection (`floor_asset_selections`) and physical campus route survey.
4. **[CLEANUP]** Remove or gate temporary `http_internal_error` stack logging once live `#admin` acceptance is signed off (`I-02`).
