# QUASAR Campus Wayfinding – Testing Report

**Date:** 2026-12-21

## Local Verification Results (Post-Fix)

### Backend (`backend/`)
- `npm.cmd ci`: Passed (234 packages installed, 0 vulnerabilities).
- `npm.cmd run build` (`prisma:generate` + `tsc --noEmit`): **Passed**
  - Generated Prisma Client `7.10.1` to `backend/generated/quasar` from `prisma/application.prisma`.
  - Generated Prisma Client `7.10.1` to `backend/generated/prisma` from `prisma/schema.prisma`.
  - TypeScript typecheck (`tsc --noEmit`) passed with 0 errors.
- `npm.cmd test` (`tsx --test test/*.test.mjs test/*.test.ts`): **Passed 47/47 tests** (0 failures, 0 skipped).

### Frontend (`frontend/`)
- `npm.cmd ci`: Passed (257 packages installed, 0 vulnerabilities).
- `npm.cmd run lint` (`tsc --noEmit`): **Passed** (0 errors).
- `npm.cmd run build` (`vite build`): **Passed** (built `dist/` in 9.54s).
- `npx.cmd tsx --test test/*.test.ts test/*.test.tsx`: **Passed 35/35 tests** (0 failures, 0 skipped).

## Not Verified Locally (External Dependencies Required)
- **Live Neon PostgreSQL connection & endpoint smoke test:** Not executed locally because `DATABASE_URL` / `QUASAR_APP_DATABASE_URL` is not present in the freshly cloned repository.
- **Live Render & Vercel deployment:** Requires pushing the verified commits to GitHub and configuring environment variables in Render and Vercel.
