# QUASAR 5.0 — Backend & Repository Audit (Historical Source Inventory)

> **Status:** This is a historical source inventory, not a current readiness decision. Phase 0.3 architecture corrections are documented in [PHASE_0_3_CORRECTION_REPORT.md](PHASE_0_3_CORRECTION_REPORT.md); no backend, database, or migration has been created. Runtime claims remain unverified until implementation and tests exist.

## 1. Executive Summary

The `QUASAR5-Campus-Wayfinding-Project` repository currently contains a **client-only React 19 + TypeScript + Vite + Three.js + Zustand** frontend located under `frontend/`. Although `express` (`^4.21.2`) and `@types/express` (`^4.17.21`) are listed in `frontend/package.json`, **there is no backend server, no API layer, and no persistent database** in the repository.

Furthermore, the frontend currently operates across **two diverging data and rendering tracks**:
1. **Authoritative Traced Track (`frontend/src/vppAtlas/`)**: Uses `campus.json` (979,927 bytes) generated from architectural drawings, with 7 floors, 160 rooms, 468 navigation nodes, 492 navigation edges, 3 stair cores (`S1`, `S2`, `S3`), 2 lift cores (`L1`, `L2`), 1 outside steel stair (`msStair`/`ms`), and embedded base64 JPEG floor-plan underlays (plus higher-resolution files in `frontend/src/vppAtlas/overlays/floor-0.jpg` through `floor-6.jpg`).
2. **Legacy Schematic Track (`frontend/src/data/campusData.ts`, `wayfinding.ts`, `three/CampusSceneEngine.ts`)**: Uses approximate proportional coordinates (`coordinateBasis: 'approximate-proportional-aicte'`) on a synthetic `1000 × 700` blueprint grid and a heuristic corridor-spine router (`isSchematicDemo: true`).

Browser-local persistence exists only in `IdentitySystemPage.tsx` via `localStorage` key `quasar-design-studio-v1`.

---

## 2. Current Technology & Dependency Inventory

Observed in `frontend/package.json`:
- **Runtime / UI**: `react` `^19.0.1`, `react-dom` `^19.0.1`, `zustand` `^5.1.0`, `framer-motion` `^15.0.3`, `lucide-react` `^0.546.0`
- **3D / Maps / QR**: `three` `^0.187.0`, `qrcode` `^1.5.4`, `jsqr` `^1.4.0`
- **Server dependency (unused)**: `express` `^4.21.2`, `dotenv` `^17.2.3`
- **AI SDK (unused in inspected pages)**: `@google/genai` `^2.4.0`
- **Build / Tooling**: `vite` `^7.3.8`, `typescript` `^7.0.2`, `@tailwindcss/vite` `^4.3.3`, `tsx` `^4.21.0`
- **Scripts**: `dev` (`vite --port=3000 --host=0.0.0.0`), `build` (`vite build`), `preview` (`vite preview`), `clean`, `lint` (`tsc --noEmit`). No backend start script or test runner exists yet.

---

## 3. Existing vs. Planned Workspace Inventory

### 3.1 Existing Application Workspaces (1–16)

| # | Workspace | Current Implementation | Data Source Used | Current Persistence / Gaps |
|---|---|---|---|---|
| 1 | Landing page & campus overview | `LandingPage.tsx` | **Mixed**: `VppAtlasMap` (backdrop) + `campusData.ts` (`CAMPUS_ROOMS.length`, `FLOORS`, `HIGHLIGHT_FACILITIES` with legacy IDs like `room-411-412`) | Static hardcoded highlights; no live announcements or facility status; legacy room IDs fail when `App.tsx` or `selectRoom` resolves against `campusData.ts` vs `ATLAS_CAMPUS`. |
| 2 | 3D campus viewer | `Interactive3DCampusPage.tsx` → `VppAtlasMap.tsx` → `app.ts` / `scene.ts` | `vppAtlas/campus.json` via `StaticRepository` | Static JSON bundle; embeds 7 base64 floor underlays inside `campus.json`; no live revision/closure updates. |
| 3 | Seven-floor explorer | `FloorExplorerPage.tsx` → `VppAtlasMap.tsx` | `vppAtlas/campus.json` (`flat: true`, `selectedFloor ?? 0`) | Reads `selectedFloor` from `useCampusStore`; no dynamic floor metadata or maintenance overlays. |
| 4 | Directory & destination search | `DirectoryPage.tsx`, `SearchFinderModal.tsx` | `ATLAS_CAMPUS` (`vppAtlas/data.ts`) | Client-side linear filtering over 160 rooms; no server-side pagination, aliases table, or visitor-visibility permissions. |
| 5 | Room detail information | `app.ts` (`showInfo()`), legacy `RoomDetailDrawer.tsx` | `ATLAS_CAMPUS` in `app.ts` | Displays `status`, `department`, `drawingArea`, `scheduleArea`, `page`, `note`; no live status, schedule, or facility availability. |
| 6 | Route planner & navigation | `NavigationPage.tsx` + `app.ts` (`findRoute`) | `ATLAS_CAMPUS` (`vppAtlas/nav.ts`) | **Duplicate route calculation**: `NavigationPage` computes route for sidebar, then `VppAtlasMap` recomputes it inside `app.ts` for 3D rendering. Legacy `useCampusStore.generateRoute()` also calls `wayfinding.ts`. |
| 7 | QR generation & scanning | `QrAndMobilePage.tsx` | `ATLAS_CAMPUS.rooms` | Generates client-side QR PNGs (`/#room=<id>`) and scans via `jsqr`. No stable backend QR registry, scan analytics, or dynamic event/alias resolution. |
| 8 | QR / mobile deep links | `App.tsx` (`?room=`, `#room=`), `app.ts` (`#room=`, `#q=`, `#route=1`, `#from=`), `NavigationPage.tsx` (`#atlas-to=`) | `App.tsx` uses `CAMPUS_ROOMS`; `app.ts` & `NavigationPage` use `ATLAS_CAMPUS` | Fragmented hash/query resolution between legacy IDs (`CAMPUS_ROOMS`) and `ATLAS_CAMPUS` IDs (`F0-012`, etc.). |
| 9 | Campus identity & branding | `IdentitySystemPage.tsx` (`identity`, `collateral` tabs), `BrandAssets.tsx` | Hardcoded arrays in `IdentitySystemPage.tsx` | No central brand/signage configuration API; `BrandAssets.tsx` imports `DirectoryCategory` from `campusData.ts`. |
| 10 | Signage studio | `IdentitySystemPage.tsx` (`signage` tab) | `ATLAS_CAMPUS.rooms` + local state | Exports local SVG; no persisted signage templates, placement records, or approved QR/accessibility labels. |
| 11 | Department & facility info | `DirectoryPage.tsx`, `IdentitySystemPage.tsx` (`directory` tab) | `ATLAS_CAMPUS` + hardcoded `departments` array | Department list in `IdentitySystemPage` is hardcoded (`ENG`, `CSE`, `VA`, `AA`, `ADM`, `SS`) and disconnected from room `department` strings. |
| 12 | Accessibility settings & info | `NavigationPage.tsx` (`accessible` toggle), `IdentitySystemPage.tsx` (`accessibility` tab) | `ATLAS_CAMPUS.edges` (`accessible` flag) + `localStorage` checklist | Audit checklist stored only in `localStorage`; no live lift/ramp operational status. |
| 13 | Research & user personas | `IdentitySystemPage.tsx` (`research`, `personas`, `concept` tabs) | Hardcoded `personas`, `journeys` + `localStorage` (`observations`, `hmws`, `criteria`, `concept`, `checks`) | Browser-only persistence; cannot be shared across team or reviewed by admins. |
| 14 | Visitor journeys & orientation | `IdentitySystemPage.tsx` (`personas` tab `journeys` array) | Hardcoded 5-step journey array | No role-specific visitor/fresher orientation flows or guided campus tours. |
| 15 | Prototype testing & feedback | `IdentitySystemPage.tsx` (`prototype` tab) | `localStorage` (`tests` array) | Browser-only persistence; no centralized usability session storage. |
| 16 | Rollout & pitch info | `IdentitySystemPage.tsx` (`rollout`, `pitch` tabs) | Hardcoded `rollout` & `pitch` arrays | Presentation content; remains static frontend content unless admin-edited. |

### 3.2 Future Operational Capabilities (17–22 — Not Yet Built)

None of the following screens or APIs exist in the current repository:
17. **Administrator dashboard**
18. **Campus event & fest management**
19. **Temporary venue & route management**
20. **Campus announcements**
21. **Operational analytics**
22. **Facility maintenance & availability**

---

## 4. Integration Gate: Dual-Data & Legacy Compatibility Risk

Before Phase 3/4 frontend integration can complete, `App.tsx`, `LandingPage.tsx`, and `useCampusStore.ts` must stop resolving room IDs against `campusData.ts`, and `room_aliases` (`kind = 'legacy_id'`) + `/api/v1/qr/resolve/:code` must provide deterministic resolution for all legacy `room-*` IDs and `?room=` / `#room=` / `#atlas-to=` links.


## Phase 0.4 status note

This audit is historical and records the source repository state; the Phase 0.4 SQL contract is documentation-only and has not been applied. The app write boundary, Prisma 7.10.1 toolchain selection, event ownership assignments, lifecycle timing and image approval evidence are specified in the Phase 0.4 addenda. Do not interpret these as implemented controls. PostgreSQL 16 contract execution and app-role tests remain outstanding.
