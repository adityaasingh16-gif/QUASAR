# QUASAR Campus Wayfinding – Database Documentation

## Prisma Schemas & Clients

The backend maintains two Prisma 7 (`7.10.1`) configurations using `@prisma/adapter-pg` (`7.10.1`) and `pg` (`8.23.1`):

1. **Application Schema (`backend/prisma/application.prisma`)**
   - **Config:** `backend/prisma.application.config.ts`
   - **Generator Output:** `backend/generated/quasar` (gitignored)
   - **PostgreSQL Schema:** `quasar`
   - **Runtime Client:** `backend/src/db/application.ts` (`createCampusClient`)
   - **Used by:** `src/server.ts`, `src/services/campus.ts`, `src/db/phase4-pg.ts`, `src/db/phase5-pg.ts`, `src/db/phase6-7-pg.ts`

2. **Q04 Schema (`backend/prisma/schema.prisma`)**
   - **Config:** `backend/prisma7.config.ts`
   - **Generator Output:** `backend/generated/prisma` (gitignored)
   - **PostgreSQL Schema:** `quasar_q04`
   - **Client:** `backend/src/db/prisma.ts`

## Connection Requirements (Neon PostgreSQL)

- Connection string is supplied via `QUASAR_APP_DATABASE_URL` or `DATABASE_URL`.
- SSL-required Neon connections (`?sslmode=require`) are supported via `@prisma/adapter-pg`.
- `createCampusClient` binds the adapter to `{ schema: 'quasar' }` without restricting the database name to `/quasar_dev`.
