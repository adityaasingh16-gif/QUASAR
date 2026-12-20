# QUASAR 5.0 — Route Graph Audit (Historical Phase 0.1 Baseline)

> This remains the read-only audit of the existing frontend graph and its benchmark, not a statement that routes are physically validated or that the future backend is implemented. The current route contract is in [ROUTE_ENGINE_DESIGN.md](ROUTE_ENGINE_DESIGN.md); Phase 0.3 status is in [PHASE_0_3_CORRECTION_REPORT.md](PHASE_0_3_CORRECTION_REPORT.md).

> **File Location Note**: This audit lives at `docs/ROUTE_GRAPH_AUDIT.md` (not at the repository root).

## 1. Existing Route Implementations Inspected

There are currently **two independent route engines** and **three call sites** in `frontend/src/`:
1. **Authoritative Traced Engine (`frontend/src/vppAtlas/nav.ts`)**: `findRoute()` runs Dijkstra over `campus.json` (`468` nodes, `492` edges), applies a `+8 m` lift-boarding penalty on `door` edges to `lift` nodes, prevents pass-through via `kind === 'destination'`, filters `e.accessible` when `accessible === true`, expands `via?: Pt[]` into `kind: 'bend'` nodes, and generates turn-by-turn steps.
2. **Duplicate Authoritative Call Sites**: `NavigationPage.tsx` calls `findRoute()` for the sidebar, and `VppAtlasMap.tsx` → `app.ts` (`runRoute()`) calls `findRoute()` a second time for 3D rendering.
3. **Legacy Schematic Engine (`frontend/src/data/wayfinding.ts`)**: `computeCampusRoute()` (`isSchematicDemo: true`) is still imported by `useCampusStore.ts` and `CampusSceneEngine.ts`.

---

## 2. Navigation Graph Inventory (`frontend/src/vppAtlas/campus.json`)

- **Total Nodes: 468** (`corridor`: `271`, `destination`: `160`, `stair`: `21`, `lift`: `14`, `entrance`: `1`, `ramp-entrance`: `1`).
- **Total Edges: 492** (`corridor`: `267`, `door`: `195`, `stair`: `18`, `lift`: `12`; `accessible: true`: `473`, `accessible: false`: `19`; `via` present on `170` edges).
- **Graph-Only Reachability**: `0 / 160` unreachable destinations from `ent@0` (`accessible: false`) and `0 / 160` from `rmp@0` (`accessible: true`).
  - **Important Distinction**: Zero unreachable nodes proves **abstract graph connectivity only**. It does **not** validate physical route validity (whether corridors avoid room polygons, whether edges cross walls only at doors, whether `via` lines stay inside navigable circulation, or whether lifts/ramps are physically operational).

---

## 3. Known Route Benchmark: `012 Administration → 001 Workshop`

Recalculated directly against `campus.json` using `nav.ts` (`F0-012@0` → `F0-001@0`, `accessible = false`):
- **Total Distance**: `87.01 m` (display: `87 m`)
- **Graph Path**: `29` graph nodes (`28` edges: `2` `door` + `26` `corridor`, all Floor `0`, all `accessible: true`)
- **Expanded Path (with `via` bends)**: `44` nodes (`15` synthetic bend points)
- **Node Sequence**: `F0-012@0 → x50@0 → i1@0 → x48@0 → x46@0 → p0@0 → a0@0 → g9@0 → x75@0 → gn@0 → x43@0 → gm@0 → x69@0 → x77@0 → x79@0 → gl@0 → g7@0 → g5@0 → x34@0 → x30@0 → x28@0 → g4@0 → x32@0 → g3@0 → g2@0 → x67@0 → x65@0 → g0@0 → F0-001@0`
- **Turn-by-Turn Steps (`10` steps)**: `Start at 012 Administration` → `Walk about 2 m` → `Turn left, then walk about 9 m` → `Turn right, then walk about 8 m` → `Turn right, then walk about 16 m` → `Turn left, then walk about 3 m` → `Turn right, then walk about 6 m` → `Turn left, then walk about 6 m` → `Turn right, then walk about 38 m` → `Arrive at 001 Workshop`.

---

## 4. Physical Validation Status (Separate Verification Requirement)

- **Current Status**: **NOT PHYSICALLY VALIDATED.** No automated polygon-intersection check, wall-crossing check, reverse-traversal `via` audit, or human floor-plan overlay inspection has been executed yet.
- **Required Before Route-Quality Sign-Off**:
  1. Automated check that every `nav_edge` (forward and reversed) and `via` polyline stays within `floors.circulation` / outside `rooms.poly` except at `door` edges.
  2. Reverse-traversal unit tests for all `170` `via` edges and inspection of near-zero-length edges (e.g., `x50@0 ↔ F0-012@0` at `0.09 m`).
  3. Human visual review of `012 → 001` and multi-floor routes overlaid on `overlays/floor-*.jpg`.
  4. `msStair` (`MS`) remains excluded from routing (`is_routable = false`) until surveyed.

## Phase 0.4 route-data status note

The 87.01 m route benchmark remains a preserved regression contract, not a runtime result from this correction pass. Graph connectivity does not establish physical route validity. Event overlays add same-floor event-only connectors; all vertical transitions remain on permanent graph edges whose core/building/floor landing relations must pass PostgreSQL constraints. Temporary closures are applied by query-time effective predicates and route output revisions; worker/SSE notifications are bounded only under healthy, no-backlog operation. The SQL contract is unexecuted, so no constraint or physical route claim is runtime-verified here.
