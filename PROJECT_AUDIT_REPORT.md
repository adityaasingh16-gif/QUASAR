# QUASAR Campus Wayfinding – Project Audit Report

**Audit Date:** 2026-12-21  
**Repository:** `https://github.com/adityaasingh16-gif/QUASAR` (branch `main`)

---

## 1. Repository Structure

The repository is organized as a monorepo with two main applications:

- `frontend/`: React 19 + TypeScript + Vite 7 + Tailwind CSS v4 + Three.js (`VppAtlasMap`, `CampusSceneEngine`).
- `backend/`: Express 5.3 + TypeScript (`tsx` runtime) + Prisma 7.10.1 + `@prisma/adapter-pg` + `pg` 8.23.1.
- `docs/`: Architecture, security, and phase documentation.

---

## 2. Backend & Prisma Audit

### Installed Versions (`backend/package.json` & `backend/package-lock.json`)
- `prisma`: `7.10.1`
- `@prisma/client`: `7.10.1`
- `@prisma/adapter-pg`: `7.10.1`
- `pg`: `8.23.1`
- `express`: `5.3.0`
- `tsx`: `4.23.16`
- `typescript`: `7.1.2`

### Prisma Schemas & Generator Configurations
The backend contains **two** Prisma schemas and **two** Prisma 7 config files (note: `prisma.config.ts` does not exist):
1. `backend/prisma/application.prisma` (configured by `backend/prisma.application.config.ts`):
   - `provider = "prisma-client"`
   - `output = "../generated/quasar"`
   - `schemas = ["quasar"]`
   - Imported by `backend/src/db/application.ts` (`../../generated/quasar/client`), which is used by `backend/src/server.ts`, `src/services/campus.ts`, `src/db/phase4-pg.ts`, `src/db/phase5-pg.ts`, and `src/db/phase6-7-pg.ts`.
2. `backend/prisma/schema.prisma` (configured by `backend/prisma7.config.ts`):
   - `provider = "prisma-client"`
   - `output = "../generated/prisma"`
   - `schemas = ["quasar_q04"]`
   - Imported by `backend/src/db/prisma.ts` (`../../generated/prisma/client`).

### Root Cause of Render Deployment Failure
Render failed with:
```text
Error [ERR_MODULE_NOT_FOUND]:
Cannot find module '/opt/render/project/src/backend/generated/quasar/client'
imported from '/opt/render/project/src/backend/src/db/application.ts'
```
1. Both `/generated/quasar` and `/generated/prisma` are listed in `backend/.gitignore` and are not committed to Git.
2. `backend/package.json` has no `build` script and no `prisma generate` step (only `start`, `test`, and `typecheck`).
3. `backend/prisma.application.config.ts` used `env('QUASAR_DEV_DATABASE_URL')`, which throws `PrismaConfigEnvError` during `prisma generate` when `QUASAR_DEV_DATABASE_URL` is unset.

### Additional Backend Production Issues Identified
1. `backend/src/server.ts` only reads `QUASAR_APP_DATABASE_URL` and does not fall back to `DATABASE_URL`.
2. `backend/src/db/application.ts` rejects any database URL whose pathname is not `/quasar_dev`, which blocks Neon databases such as `/neondb` or `/quasar`.
3. `backend/src/server.ts` calls `.listen(port)` without explicitly binding `'0.0.0.0'`.
4. `backend/src/server.ts` only configures `CORS_ALLOWED_ORIGINS` when `SESSION_HMAC_KEY` is set; if `SESSION_HMAC_KEY` is omitted, cross-origin requests from Vercel receive no CORS headers.

---

## 3. Frontend Audit

- `frontend/src/data/campusApi.ts` enables API mode when `VITE_QUASAR_DATA_SOURCE === 'api'`.
- `SearchFinderModal.tsx`, `QrAndMobilePage.tsx`, `IdentitySystemPage.tsx`, `LandingPage.tsx`, `DirectoryPage.tsx`, and `NavigationPage.tsx` already integrate with `useCampusCatalog()` / `useCampusApi` when API mode is enabled, and preserve `ATLAS_CAMPUS` for offline mode.
- **Production Gap:** `campusApi.ts`, `routeApi.ts`, `adminApi.ts`, `CampusUpdates.tsx`, and `campusConditions.tsx` hardcode relative `/api/v1/...` paths. This works locally via Vite's `server.proxy`, but in production on Vercel it requires a configurable `VITE_API_BASE_URL` pointing to the deployed Render backend.

---

## 4. Baseline Verification Results (Before Fixes)
- **Backend:** After generating both Prisma clients, `npm run typecheck` passed and `npm test` passed **47/47** tests.
- **Frontend:** `npm run lint` (`tsc --noEmit`) passed, `npm run build` (`vite build`) passed, and `npx tsx --test test/*.test.ts test/*.test.tsx` passed **35/35** tests.
