# Codex Task — Integrate VPP ATLAS into QUASAR 5.0

You are working in this workspace:
- `frontend/` — existing QUASAR 5.0 React + TypeScript + Vite frontend.
- `vpp-atlas-source/` — original VPP ATLAS source archive extracted here, including `vpp-atlas.html` and its source assets/data.

## Goal
Integrate the actual VPP ATLAS architectural geometry, room metadata, floor layouts and route graph into the existing React frontend. Do NOT create a replacement campus model and do NOT embed the old HTML in an iframe. Preserve the real blueprint-derived A-Wing/B-Wing footprints, room polygons, corridors, stairs, lifts, door positions and seven floor layouts.

## Mandatory workflow
1. Read both projects completely enough to understand their structure, dependencies, scene setup, coordinate systems, data schemas, floor elevations and navigation implementation.
2. Inspect the VPP ATLAS HTML and every referenced source asset/data file. Identify how the original scene is built and how room polygons, floor geometry and route connections are represented.
3. Inspect the frontend pages, components, state management and current 3D scene. Identify duplicate/schematic geometry and routing.
4. Before editing, write a concise integration plan and list risks/coordinate conversions.
5. Preserve the existing frontend design and routes. Make a backup or use a new git branch before risky edits; do not overwrite source assets.
6. Create one authoritative campus data/model adapter sourced from VPP ATLAS. Avoid duplicate room databases.
7. Integrate geometry and room polygons into the existing Three.js/React Three Fiber scene using the correct coordinate transform. Preserve architectural proportions and room adjacency.
8. Connect floor selector, exploded view, room search, room details, 2D plan and 3D selection to the same room IDs and source data.
9. Reuse the traced route graph for route calculation. Clearly label uncertain/unverified links; do not fabricate step-free access or measured distances.
10. Add realistic materials/interior details only as a visual layer. Do not change the blueprint-derived geometry or imply undocumented furniture/dimensions are surveyed facts.
11. Optimize for ordinary laptops and mobile devices; include a 2D/static fallback if WebGL is unavailable.
12. Run the existing typecheck/lint and production build, fix regressions, and report what was actually tested.

## Important constraints
- Do not fabricate dimensions, coordinates, room names, doors, routes or architectural features.
- Preserve source status/provenance such as cross-checked, drawing-only, conflict or other verification notes if present.
- Do not silently discard any existing useful frontend functionality.
- Do not claim a feature is complete unless it is implemented and tested.
- Do not start a destructive rewrite. Work incrementally and explain each integration milestone.
- Do not commit, deploy, publish, or upload anything unless explicitly asked.

## Deliverables
- Integrated React frontend using the real VPP ATLAS model/data.
- Seven-floor selection and exploded view.
- Searchable room directory with synchronized 2D/3D highlighting.
- Route visualization based on the source route graph and its limitations.
- Updated documentation explaining the data adapter, coordinate transform, assets and how to run the app.
- Final report: files changed, features integrated, verification status, remaining limitations, build/test output.

Start by inspecting the repository structures and source code. Do not edit files until the analysis and integration plan are presented.
