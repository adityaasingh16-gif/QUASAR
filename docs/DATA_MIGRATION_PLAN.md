# QUASAR 5.0 — Data Migration & Preservation Plan (Phase 0.3 Corrected)

## 1. Floor-Plan Image Comparison Manifest (Blocker 1 Resolution)

Both floor-plan image representations in the repository (`campus.json` embedded `underlay.uri` base64 JPEGs and `frontend/src/vppAtlas/overlays/floor-{0..6}.jpg`) were inspected by decoding their JPEG headers, computing full SHA-256 checksums, and comparing aspect ratios against `floors[i].underlay.corners`.

**Unsupported Claim Removed**: Earlier Phase 0.1 text inferred "~2× higher resolution" from byte size. Actual decoded dimensions show **that inference was wrong**: the `overlays/floor-*.jpg` files are `1600 px` wide but have **tall, uncropped full-sheet aspect ratios (`1.2374–1.5920`)**, whereas the embedded `campus.json` images (`1500 px` wide, aspect `2.3622–2.5729`) are **cropped to match `underlay.corners`**.

### 1.1 Per-Floor Comparison Manifest (Floors 0–6)

| Floor | Embedded (`campus.json`) | Separate (`overlays/floor-N.jpg`) | `underlay.corners` Frame | Aspect / Cropping / Alignment |
|---|---|---|---|---|
| **0** Ground | `JPEG`, `1500×614` (aspect `2.4430`), `83,693 B`<br>`sha256: b3b2f6e984fce700a83ea251342b28eab83a9230171f1bb2de88f2c7615813c9` | `JPEG`, `1600×1163` (aspect `1.3758`), `177,390 B`<br>`sha256: da3bc584a38664da7b4de2a369a7492be5ada403e298e0f9c002e15208b35de8` | `94.64m × 38.73m`<br>(aspect `2.4436`) | Embedded matches `corners` aspect (`2.4430` vs `2.4436`). Separate file includes uncropped margins. |
| **1** First | `JPEG`, `1500×611` (aspect `2.4550`), `78,351 B`<br>`sha256: 17699ac08d79d1adffd43ddc29c2d1bdf33193b5aef711dd2e1a07597625f67d` | `JPEG`, `1600×1243` (aspect `1.2872`), `166,482 B`<br>`sha256: adef9456d10512d0e0f38a014c5f3b8287dd622b65c2326b4f9e8fdee5b967c3` | `~95.1m × 38.3m`<br>(aspect `~2.48`) | Embedded cropped to building footprint; separate file uncropped. |
| **2** Second | `JPEG`, `1500×591` (aspect `2.5381`), `71,745 B`<br>`sha256: 80b7d78a96924e000fcac3bd325bac4ab8e210c48bb5e1d3d613bd389f0b6eee` | `JPEG`, `1600×1182` (aspect `1.3536`), `161,484 B`<br>`sha256: 20046fad076e000de78dd0e13c186d60ce30bb9fd709439ac9c7a60c9a74600f` | `~94.5m × 38.3m`<br>(aspect `~2.47`) | Embedded cropped to building footprint; separate file uncropped. |
| **3** Third | `JPEG`, `1500×600` (aspect `2.5000`), `71,939 B`<br>`sha256: a7aeb34c9c2db70052954cff7d667c3b3f60522445145ba5299d02b3b3e9534a` | `JPEG`, `1600×1203` (aspect `1.3300`), `159,570 B`<br>`sha256: f0a52d791718ca7f9a7ec350b348ae8d4de53cc887374fa4ec99ba36f6148b0f` | `~94.8m × 38.3m`<br>(aspect `~2.48`) | Embedded cropped to building footprint; separate file uncropped. |
| **4** Fourth | `JPEG`, `1500×635` (aspect `2.3622`), `72,577 B`<br>`sha256: 7f7c0940398607f44b58f4a571a35f9ad2faf462783c1df8eb4c23064a935bfc` | `JPEG`, `1600×1293` (aspect `1.2374`), `166,267 B`<br>`sha256: 506adbfbb588c522f0dd7489e93b52af813a3e41f50e9518cea994680b22713d` | `~95.3m × 38.7m`<br>(aspect `~2.46`) | Embedded cropped to building footprint; separate file uncropped. |
| **5** Fifth | `JPEG`, `1500×587` (aspect `2.5554`), `70,698 B`<br>`sha256: 8810b1de0b90382dae3eb5b289197aa3580bcab4d412def2301827a6195fad19` | `JPEG`, `1600×1112` (aspect `1.4388`), `158,213 B`<br>`sha256: 390d0df196f4fa7162ff42e33acb2f74040370d0e651340f89a362f3f17ed5dd` | `~94.5m × 38.1m`<br>(aspect `~2.48`) | Embedded cropped to building footprint; separate file uncropped. |
| **6** Sixth | `JPEG`, `1500×583` (aspect `2.5729`), `78,691 B`<br>`sha256: da4f1a0185759fa72a799a2a20c0b949be1873f8b83e328063e3543d3dd430d7` | `JPEG`, `1600×1005` (aspect `1.5920`), `162,523 B`<br>`sha256: f36c96d40fcff53c066996c7b9501dd59b4455cab53890ae3ca1eb6da02d9d47` | `~94.7m × 38.9m`<br>(aspect `~2.43`) | Embedded cropped to building footprint; separate file uncropped. |

### 1.2 Preservation & Canonical Selection Policy
- **Both Originals Preserved**: Neither `campus.json` nor `overlays/floor-*.jpg` is modified or deleted. During import, **both** versions are decoded, verified (JPEG magic bytes, dimensions, aspect ratio, SHA-256), and stored in `media_assets` + `floor_asset_variants` (`variant = 'embedded_registered' | 'overlay_sheet'`).
- **No unsupported canonical selection**: Preserve both exact original variants and their manifest hashes. File size is not a correctness criterion. Human review compares dimensions, aspect ratio, actual rendered content, file format, SHA-256, floor assignment, and registration corner alignment. Both records remain `pending_visual_review` until the reviewer signs the selected row with `approved_by` and `approved_at`. The DB check and one-canonical-per-floor partial unique index reject an unapproved or multiple selection. `floors` has no `underlay_asset_id`; the API serves an underlay only by joining the approved canonical variant. Until approval, the underlay is null/unavailable. Do not modify or discard either source image.

---

## 2. Complete Source-to-Database Field Mapping

| Source (`campus.json`) | Target Table & Columns | Preservation / Validation Rule |
|---|---|---|
| `meta.pxPerMetre`, `meta.floorHeight`, `entry.steps`, `entry.ramp`, `shell`, `solar` | `campuses` (`px_per_metre`, `floor_height_m`, `entry_steps_json`, `entry_ramp_json`, `shell_json`, `solar_json`) | Lossless copy; Zod validates all nested `[x, z]` coordinates are finite. |
| `meta.unlocated[]` (`020`, `024`) | `unlocated_spaces` (`UNLOC-020`, `UNLOC-024`) | Exact `room_no`, `schedule_type`, `schedule_area_sqm`. |
| `floors[]` + `meta.registration[level]` | `floors` (`F0`..`F6`, `level`, `drawing_page`, `registration_mean_m`, `registration_max_m`, `underlay_corners_json`, `circulation_json`, `walls_json`, `notes_json`) + `floor_asset_variants` | Both image variants archived in `media_assets`; `underlay_corners_json` validated as 4 finite `[x, z]` points. |
| `core.stairs[]`, `core.lifts[]`, `core.msStair` + `core.ms` | `vertical_cores` (`S1..S3`, `L1..L2`, `MS`) + `vertical_core_landings` | `S1..S3`, `L1..L2` seed landings for levels `0..6`; `MS` has `is_routable = false`, `ms_tower_json` stores multi-level geometry. |
| `rooms[]` (160) | `rooms` (`id` PK, `floor_id`, `floor_level`, `room_no`, `name`, `category`, `wing`, `poly_json`, `door_x`, `door_z`, `drawing_area_sqm`, `schedule_type`, `schedule_area_sqm`, `traced_area_sqm`, `department_raw`, `verification_status`, `note`, `source_page`) | `department_raw` copied verbatim; `department_id` set `NULL` unless explicitly mapped. |
| `nodes[]` (468) | `nav_nodes` (`id` PK, `floor_id`, `floor_level`, `x`, `z`, `kind`, `room_id`, `core_id`, `core_kind`) | Composite FKs enforce floor & core-landing consistency. |
| `edges[]` (492) | `nav_edges` (`id` = `kind:min<->max`, `node_a_id`, `node_b_id`, `kind`, `distance_m`, `is_accessible`, `accessibility_status`, `via_json`) | Rejects duplicate/reversed edges; enforces same-floor check for `corridor`/`door`. |
| `app.ts` `ALIAS` + full `campusData.ts` legacy IDs | `room_aliases` (`synonym`, `legacy_id`) | Complete manifest of all legacy `campusData.ts` IDs verified before legacy retirement. |

---

## 3. Idempotency, Dry-Run, Admin-Edit Protection & Rollback

1. **Dry-Run (`--dry-run`)**: Validates Zod schemas, finite coordinates, image decodes/checksums, and edge invariants; prints diff without writing.
2. **Admin-Edit & Source-Diff Policy**:
   - Rows with `edited_by_admin = TRUE` (on `rooms`, `room_aliases`, `floors`, `vertical_cores`) are **never** overwritten by repeat imports.
   - If source data removes or changes an admin-edited entity, the importer logs a `SOURCE_CONFLICT_NEEDS_REVIEW` record (preserving the admin row and attaching the incoming source diff) for manual resolution.
3. **Atomic Rollback & Backup**: Single `Serializable` transaction; any count or field-hash mismatch aborts cleanly. Initialize the singleton `outbox_state` row as `(TRUE, 0, 1)` in the schema migration. The initial seed is a baseline snapshot and does not fabricate live-change events; initialize `data_revisions` deterministically. Pre-migration `pg_dump -U quasar_backup -Fc` and `pg_restore` verification required before production runs.

4. **Idempotent Identity Mapping**: Source IDs are inserted as stable primary keys with `INSERT ... ON CONFLICT (id) DO UPDATE` only under the explicit source-diff/admin-edit policy above. Unique source keys and the importer transaction prevent duplicate floors, rooms, nodes, edges, or variants. Re-running an unchanged import must yield no duplicate rows and identical canonical IDs. Verify all 7 floors, 160 rooms, 468 nodes, 492 edges, 2 unlocated spaces, 103 cross-checked, 47 drawing-only, and 10 conflict statuses against the source manifest.

## Phase 0.4 import and floor asset gate

The import remains idempotent by stable source primary keys and unique source keys; conflict updates must compare the full source record and preserve admin edits with explicit conflict records. The seven floors, 160 rooms, 468 nodes, 492 edges, 2 unlocated spaces, and verification groups (103 cross-checked, 47 drawing-only, 10 conflict) are source-data targets, not imported database counts. Both original floor-image variants stay stored with their original SHA-256 values and floor assignments. Do not write any floor canonical selection during import. Image approval requires a separate append-only review with both hashes, actual visual-content comparison, dimensions/aspect ratio review, registration-corner alignment, reviewer, timestamp, rationale, decision and evidence reference. Larger file size is not a correctness signal. Import must fail closed if the selected variant is not an approved variant for that exact floor.

The initial baseline import is performed by a separate, short-lived importer role before the API role is enabled; normal event-producing writes remain restricted to stored mutation procedures. An unchanged repeat import must not emit operational events or duplicate rows. `rooms` preserves `UNIQUE(id, building_id, floor_id, floor_level)` without non-existent core columns, and vertical `stair` edges permit `core_kind IN ('stair', 'external_stair')` while `MS` stays non-routable until surveyed. No database/import was executed during Phase 0.4 or Phase 0.4.1.
