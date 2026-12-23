# QUASAR Campus Wayfinding – Deployment Guide

## 1. Render (Backend API)

- **Root Directory:** `backend`
- **Runtime:** Node.js (tested on Node `v26.13.1`; `package.json` uses `"type": "module"` and `tsx`)
- **Build Command:**
  ```bash
  npm ci && npm run build
  ```
  `npm run build` executes:
  1. `npm run prisma:generate` (`prisma generate --config prisma.application.config.ts && prisma generate --config prisma7.config.ts`)
  2. `npm run typecheck` (`tsc --noEmit`)
- **Start Command:**
  ```bash
  npm start
  ```
  Executes `tsx src/server.ts`, binding to `0.0.0.0` on `process.env.PORT` (defaults to `3001`).

### Required Render Environment Variables
Read directly from `backend/src/server.ts` and `backend/src/security/tokens.ts`:
- `DATABASE_URL` (or `QUASAR_APP_DATABASE_URL`): Neon PostgreSQL connection string (`?sslmode=require`).
- `NODE_ENV`: `production`
- `PORT`: Provided automatically by Render.
- `CORS_ALLOWED_ORIGINS`: Comma-separated list of allowed frontend origins (e.g. `https://your-app.vercel.app`).
- **Optional (only if enabling Phase 4 Admin Auth routes):**
  - `SESSION_HMAC_KEY`: Secret key for session/CSRF HMACs.
  - `SESSION_HMAC_KEY_ID` / `SESSION_HMAC_PREVIOUS_KEYS` (optional key rotation).

> **Note on Cross-Site Admin Cookies:** `backend/src/app.ts` sets `SameSite=Lax` on `quasar_session` and `quasar_csrf` cookies. If deploying frontend and backend on different domains (Vercel + Render), public read/routing endpoints work via `CORS_ALLOWED_ORIGINS`, while cookie-based admin auth requires either a same-site proxy/rewrite on Vercel or `SameSite=None; Secure`.

---

## 2. Vercel (Frontend)

- **Root Directory:** `frontend`
- **Build Command:** `npm run build` (`vite build`)
- **Output Directory:** `dist`

### Required Vercel Environment Variables
- `VITE_QUASAR_DATA_SOURCE=api`
- `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`

---

## 3. Git & Deployment Steps

```bash
git status
git add backend/package.json backend/prisma.application.config.ts backend/src/db/application.ts backend/src/server.ts backend/src/app.ts frontend/src/data/campusApi.ts frontend/src/data/routeApi.ts frontend/src/data/adminApi.ts frontend/src/components/CampusUpdates.tsx frontend/src/data/campusConditions.tsx PROJECT_AUDIT_REPORT.md DEPLOYMENT_GUIDE.md DATABASE_DOCUMENTATION.md API_DOCUMENTATION.md TESTING_REPORT.md
git commit -m "Fix Prisma generation, Neon DB config, CORS, and Vercel API base URL"
git push origin main
```

After pushing to `main`:
1. Trigger a fresh Render deploy (or wait for auto-deploy) and verify `GET https://<render-url>/api/v1/health` returns `{"status":"ok","db":"connected"}`.
2. Deploy on Vercel with `VITE_QUASAR_DATA_SOURCE=api` and `VITE_API_BASE_URL` set to the Render URL.
