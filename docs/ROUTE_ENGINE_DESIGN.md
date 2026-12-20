# QUASAR 5.0 — Authoritative Route Engine Design (Phase 0.3 Corrected)

## 1. Single Authoritative Route Result & Atomic Snapshot

`POST /api/v1/routes/compute` is the **sole route calculation service**.
- **Shared Result Contract**: `NavigationPage.tsx` calls `POST /api/v1/routes/compute` once and passes the **exact `RouteResponse` object** into `<VppAtlasMap computedRoute={route} />`. `VppAtlasMap` / `app.ts` **must not** call `findRoute()` or fetch a second route.
- **Atomic Snapshot & Revisions**: Route computation executes inside a single `REPEATABLE READ` read transaction (or against a versioned `GraphSnapshot` paired with a single `REPEATABLE READ` query of `temporary_conditions`, `vertical_cores`, `events`, and `data_revisions`), ensuring the geometry, active conditions, and returned `revisions: { navigation, conditions, events }` come from the **exact same committed database snapshot**.

---

## 2. Distance Accounting & Via Geometry Validation

- **Total Distance Invariant**: `metres` is the sum of `nav_edges.distance_m` across traversed graph edges (preserving `87.01 m` for `F0-012@0 → F0-001@0`).
- **Expanded Geometry**: `via_json` (`node_a_id → node_b_id`) is reversed when traversing `node_b_id → node_a_id` and expanded into `[node_a, ...via, node_b]` (`ExpandedNavNode[]`) without double-counting `metres`.
- **Endpoint-Inclusive Via Plausibility**: Importer/graph loader validates `distance(node_a, via[0]) + sum(via segments) + distance(via[last], node_b)` against `distance_m` (flagging `> ±15%` or `> ±1.5 m` for human drawing review).

---

## 3. Vertical Transitions, Event Graph & Accessibility Semantics

- **Core & Landing Integrity**: `S1..S3` and `L1..L2` vertical edges connect matching `core_id`s across adjacent levels (`ABS(node_a_floor - node_b_floor) = 1`), enforced by `vertical_core_landings` composite FKs. `MS` (`external_stair`) has `is_routable = false`.
- **Event Graph Overlay**: When `eventId` is supplied, `events` is checked for `status IN ('scheduled','active') AND starts_at <= now() AND ends_at > now()`. Expired/cancelled events return `410 EVENT_EXPIRED`. Event venue destinations and event graph connectors belong to that event and floor; they connect only on the same floor to permanent nodes. Cross-floor travel uses only matching permanent vertical cores and edges. The event graph is overlaid in memory without mutating permanent `nav_nodes`/`nav_edges`.
- **Accessibility Three-State & Consistency**:
  - DB `CHECK` guarantees `is_accessible = TRUE ↔ accessibility_status IN ('verified_accessible','traced_unverified')` and `is_accessible = FALSE ↔ accessibility_status = 'not_accessible'`.
  - If any traversed edge is `traced_unverified`, the response sets `accessibilityStatus: 'traced_unverified'` and lists the specific unverified components (e.g., `["Ramp entrance rmp@0", "Lift L1"]`) in `warnings[]`.
- **Error Responses**: `404 NOT_FOUND` (unknown origin/destination), `410 EVENT_EXPIRED`, `422 UNPROCESSABLE_ROUTE` (`NO_ACCESSIBLE_PATH` / `DISCONNECTED_BY_CONDITION` with `blockingConditions[]`).

## 4. Physical validity, stale results, and transition semantics

Graph reachability proves only that the stored abstract graph connects two nodes. It does not prove that an edge avoids room interiors or walls, crosses a real door opening, follows open-to-sky geometry, or is registered correctly against the plan. Preserve all via points in endpoint order (reverse the full geometry when traversing an undirected edge backwards); do not simplify or independently recalculate renderer geometry. Human floor-plan and onsite review remain required before routes are represented as physically verified.

Accessibility is three-valued: a route containing `traced_unverified` components remains available only with explicit component warnings; an unknown property must not be silently reported as accessible. A requested step-free route excludes stairs and any edge/core that is not verified accessible. Stair/lift edges must join adjacent floors on the same core and landings; lift/stair outages and temporary closures are evaluated at request time.

The response's navigation, conditions, and events revisions are read from the same snapshot used for the route. A client detects a stale route when any relevant revision differs from its latest revision and requests a new authoritative result. Temporary conditions apply only when status is scheduled/active and the effective time interval contains the query time. Event destinations likewise stop being active at `ends_at`, regardless of worker delay. No runtime implementation or physical validation is claimed in Phase 0.3.

## Phase 0.4 shared route and lifecycle semantics

The single backend route result remains authoritative for both NavigationPage and VppAtlasMap. Temporary-condition effectiveness is evaluated at request time using active status and `starts_at <= statement_timestamp() AND statement_timestamp() < ends_at`; expired/cancelled records are excluded unconditionally. Revision snapshots include route-relevant conditions and event state. A one-second worker supplies durable revision/outbox notifications, with a healthy/no-backlog target of at most two seconds; clients also revalidate at scheduled boundaries. Event-specific vertices/edges are same-floor connectors attached to permanent graph nodes; vertical movement always uses validated permanent stair/lift cores and landings.
