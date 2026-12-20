# QUASAR 5.0 × VPP ATLAS — Integration Plan

## Repository analysis (pre-edit)
- Existing React app: React 19 + TypeScript + Vite + Three.js, Zustand, Framer Motion and Tailwind. Main routes are Landing, 3D Campus, Floors, Navigation, Directory and QR/Mobile.
- Existing rendering: `frontend/src/three/CampusSceneEngine.ts` is a custom Three.js renderer and generates procedural campus/floor geometry from `frontend/src/data/campusData.ts`.
- Existing directory: `campusData.ts` contains manually authored/proportional room rectangles, approximate footprint polygons and room coordinates; its own type explicitly calls the coordinate basis approximate.
- Existing wayfinding: `frontend/src/data/wayfinding.ts` constructs corridor-spine routes heuristically and marks every result `isSchematicDemo: true`. It must not remain the authoritative route engine.
- Existing state: `useCampusStore.ts` owns section, floor, selection, camera, filters and route state; preserve its UI contract where practical.
- VPP ATLAS data contract: `vpp-atlas-source/vpp-atlas/src/data.ts` defines Campus, Floor, Room, NavNode and NavEdge. `data/campus.json` is generated from `data/trace.py` and contains seven floor drawings, wall/circulation polygons, room polygons and provenance, stairs/lifts, entry geometry, and a traced navigation graph.
- VPP ATLAS renderer: `src/scene.ts` builds floor plates, room fills, inked walls, stairs/landings/rails, lifts and exterior shell directly from the Campus schema. `src/nav.ts` runs Dijkstra over traced graph edges and derives turn-by-turn steps. `VppAtlasMap.tsx` is the source React integration surface. The standalone HTML is a bundled build, not the integration target.
- Architectural coordinate system: source geometry is in registered plan coordinates (metres; X/Z), with floor elevation derived from `campus.meta.floorHeight`. Source room polygons and nav coordinates share that frame. Preserve these values; only apply a documented scene-level centering/scale transform if needed.

## Integration plan
1. Create a backup/branch before edits and record the baseline TypeScript/build status.
2. Inspect the full generated `campus.json` schema, source component props/events, scene construction/disposal, frontend renderer lifecycle and all feature page contracts.
3. Add a typed campus adapter that imports the VPP ATLAS JSON as the single authoritative geometry/room/floor/navigation source. Keep original source files untouched.
4. Replace procedural geometry in the existing scene engine with source-derived floor/exterior geometry (or mount the VPP ATLAS React scene as the one shared renderer), ensuring there is only one WebGL renderer per active viewport and deterministic cleanup.
5. Adapt Zustand selection/floor state to source room IDs; migrate directory/search/drawer data to source room metadata and verification status. Keep existing visual identity and page navigation.
6. Replace schematic routing with VPP ATLAS Dijkstra over `nodes`/`edges`; only report step-free routes where source edges are marked accessible. Preserve route provenance and unavailable-route messaging.
7. Bind 2D plan selection and 3D raycast selection to the same source room IDs. Reuse source underlay/circulation/room polygons for the blueprint.
8. Add floor isolation/exploded/transparency/camera controls without mutating source coordinates; optimize renderer pixel ratio, shadows, geometry/material reuse, lazy loading and disposal.
9. Run typecheck and production build, then browser-level checks for all seven floors, selection, search, isolation/explode, blueprint sync, routing and responsive fallback. Clearly report checks not executable in this environment.

## Risks / decisions
- The current frontend's room IDs, room shapes, room names and 2D coordinate frame differ from VPP ATLAS. Do not merge by room number alone where ambiguity exists; create a stable source-ID mapping and retain source notes/status.
- Existing 2D blueprint is based on a synthetic 1000×700 coordinate system. It must be replaced/adapted to source registered coordinates, not stretched to fit.
- Source geometry may contain documented drawing-only/conflict records and proposed external stairs. Preserve those statuses; do not treat unverified/proposed connections as verified routes.
- The source standalone build and the React frontend currently use different Three.js versions. Reuse source modules under the frontend's installed Three.js dependency rather than loading a second renderer/runtime.
- Realistic furniture/material details are not surveyed data. Any enhancement must be visually separate and explicitly marked estimated.
- No deployment, publishing or commit will be performed.

## Phase 0–8 gates (authoritative phase map)

This existing integration plan is the authoritative execution roadmap; the numbered integration steps above remain work items inside the phases, not additional milestones. Phase 0 — architecture closure and review. Phase 1 — PostgreSQL schema, safe import and rollback proof. Phase 2 — backend read APIs and revision-aware map/directory data. Phase 3 — authoritative route engine and geometry integration. Phase 4 — authentication, RBAC, administration and audit. Phase 5 — events, temporary conditions, announcements and SSE lifecycle. Phase 6 — QR/mobile, visitor journeys and accessibility. Phase 7 — analytics, research/testing, rollout and operational readiness. Phase 8 — final acceptance, deployment readiness and handoff. Each phase requires documented acceptance evidence before the next begins. Phase 0.4 has not self-approved Phase 1; independent review and PostgreSQL 16 execution remain required. Phase 0.4.1 resolves the static SQL and grant defects in `docs/sql/phase_0_4_schema_contract.sql`, while Phase 1 remains NOT READY until PostgreSQL 16 execution and independent review pass.
