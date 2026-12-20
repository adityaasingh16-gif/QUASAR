# Phase 1 source-to-database mapping

The destination is `quasar_dev`, schema `quasar`. The application migration is `backend/prisma/application-migrations/202612180001_campus_baseline/migration.sql`. The user reports that the database contains verified campus data. Codex has not independently checked the live database. The original validation schema and Prisma files remain separate.

## Source preservation

`source_documents.id` is the SHA-256 of the original file bytes. `content` retains those bytes and `source_path` records the source location. `source_records` holds the source collection, zero-based ordinal and JSON record, with a unique document/collection/ordinal key. The original document preserves the exact JSON representation, including embedded image data. `import_runs` records the document, start and finish times, outcome, counts and issues. Each mapped source entity references its source record.

| Source field | Destination |
| --- | --- |
| `meta.pxPerMetre`, `meta.floorHeight` | `campuses.px_per_metre`, `floor_height_m` |
| `meta`, `entry.steps`, `entry.ramp`, `shell`, `solar`, `core.court` | `campuses.geometry` as structured JSON and the original root source record |
| Campus/building identity | Proposed internal IDs `campus`, `campus-building`. The building name must be supplied from an approved naming source. |
| `floors[].level`, `name`, `drawingPage` | `floors.id` as `F${level}`, `level`, `name`, `drawing_page` |
| `floors[].registration`, `underlay.corners`, `circulation`, `walls`, `notes` | `floors.registration`, `corners`, `circulation`, `walls`, `notes` |
| `rooms[].id`, `floor`, `no`, `name`, `category`, `wing` | `rooms.id`, `floor_id`, `floor_level`, `room_no`, `name`, `category`, `wing` |
| `rooms[].poly`, `door` | `rooms.polygon`, `door` in the original X/Z coordinate frame |
| `rooms[].drawingArea`, `scheduleType`, `scheduleArea`, `department`, `tracedArea` | `rooms.drawing_area`, `schedule_type`, `schedule_area`, `department_raw`, `traced_area` |
| `rooms[].status`, `note`, `page` | `rooms.status`, `note`, `source_page`. Preserve drawing-only and conflict records. |
| `meta.unlocated[].no`, `type`, `area` | `unlocated_spaces.id` as `UNLOC-${no}`, `room_no`, `schedule_type`, `schedule_area`. No floor or coordinates are inferred. |
| `core.stairs[]`, `core.lifts[]` | `vertical_cores.id`, `kind`, `geometry` containing the complete original core record |
| `core.ms`, `core.msStair` | `vertical_cores` record `MS`, kind `external_stair`, `routable=false`, original geometry |
| Stair/lift `nodes[].ref` and `floor` | `vertical_core_landings.core_id`, `floor_id`, `floor_level`, `building_id` derived from actual node references |
| `nodes[].id`, `floor`, `kind`, `x`, `z`, `ref` | `nav_nodes.id`, floor/building columns, `kind`, `x`, `z`; destination reference becomes `room_id`, vertical reference becomes `core_id` and `core_kind` |
| `edges[].a`, `b`, `kind`, `m`, `accessible` | `nav_edges.node_a_id`, `node_b_id`, `kind`, `distance_m`, `accessible`. Endpoint order stays as supplied. Floor and core columns come from the referenced nodes. |
| `edges[].via` | `nav_edge_via_points.ordinal`, `x`, `z` in source order. `nav_edges.via_present` distinguishes an absent field from an empty array. |
| Embedded `floors[].underlay.uri`, separate `overlays/floor-N.jpg` | Original JPEG bytes in `media_assets.content`, SHA-256 in `id`, dimensions and byte count in metadata. `floor_asset_variants` records floor, variant and source name. No canonical selection. |

Source IDs are preserved where present. The source has no edge ID. The proposed `kind:sorted-endpoint-a<->sorted-endpoint-b` key is deterministic for the current source. The mapper rejects delimiter ambiguity and duplicate keys. Source ordinal and original endpoint order remain available for tracing. A future source with parallel edges of the same kind and endpoints needs a reviewed identity rule before import.

## Relational checks

The migration uses composite foreign keys to bind rooms and nodes to the correct building and floor. Vertical edges reference both endpoints with the same core and kind. Horizontal edges stay on one floor. An expression index rejects reversed duplicate edges. Ordered via points use an edge/ordinal primary key. JSON fields retain nested drawing geometry, and the offline importer checks coordinate pairs. SQL checks cover scalar ranges and top-level JSON shapes. Full nested geometry validation remains an import responsibility.

The Prisma schema models tables and relations. SQL owns CHECK constraints and the expression index. Prisma validation and a schema-to-SQL comparison were performed offline. Live PostgreSQL results are user-reported; see `PHASE_1_IMPORT_REPORT.md` for the evidence boundary.
