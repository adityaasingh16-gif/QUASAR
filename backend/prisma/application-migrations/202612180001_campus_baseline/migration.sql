-- Phase 1 campus data baseline. Review before applying to quasar_dev.
-- This migration contains data structures only. Database role provisioning
-- remains a separate unresolved deployment requirement.
CREATE SCHEMA IF NOT EXISTS quasar;

CREATE TABLE quasar.source_documents (
  id text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{64}$'),
  source_path text NOT NULL,
  content bytea NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE quasar.import_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id text NOT NULL REFERENCES quasar.source_documents(id) ON DELETE RESTRICT,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL CHECK (status IN ('running','completed','failed')),
  counts jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(counts) = 'object'),
  issues jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(issues) = 'array'),
  CHECK (finished_at IS NULL OR finished_at >= started_at)
);
CREATE TABLE quasar.source_records (
  id text PRIMARY KEY,
  document_id text NOT NULL REFERENCES quasar.source_documents(id) ON DELETE RESTRICT,
  collection text NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  record jsonb NOT NULL,
  UNIQUE (document_id, collection, ordinal)
);
CREATE TABLE quasar.campuses (
  id text PRIMARY KEY,
  source_record_id text NOT NULL UNIQUE REFERENCES quasar.source_records(id) ON DELETE RESTRICT,
  px_per_metre double precision NOT NULL CHECK (px_per_metre > 0 AND px_per_metre < 'Infinity'::float8),
  floor_height_m double precision NOT NULL CHECK (floor_height_m > 0 AND floor_height_m < 'Infinity'::float8),
  geometry jsonb NOT NULL CHECK (jsonb_typeof(geometry) = 'object')
);
CREATE TABLE quasar.buildings (
  id text PRIMARY KEY,
  campus_id text NOT NULL REFERENCES quasar.campuses(id) ON DELETE RESTRICT,
  name text NOT NULL
);
CREATE INDEX buildings_campus_idx ON quasar.buildings(campus_id);
CREATE TABLE quasar.floors (
  id text PRIMARY KEY,
  building_id text NOT NULL REFERENCES quasar.buildings(id) ON DELETE RESTRICT,
  source_record_id text NOT NULL UNIQUE REFERENCES quasar.source_records(id) ON DELETE RESTRICT,
  level integer NOT NULL,
  name text NOT NULL,
  drawing_page integer NOT NULL CHECK (drawing_page > 0),
  registration jsonb NOT NULL CHECK (jsonb_typeof(registration) = 'object'),
  corners jsonb NOT NULL CHECK (jsonb_typeof(corners) = 'array' AND jsonb_array_length(corners) = 4),
  circulation jsonb NOT NULL CHECK (jsonb_typeof(circulation) = 'array'),
  walls jsonb NOT NULL CHECK (jsonb_typeof(walls) = 'array'),
  notes jsonb NOT NULL CHECK (jsonb_typeof(notes) = 'array'),
  UNIQUE (building_id, level),
  UNIQUE (id, building_id, level)
);
CREATE TABLE quasar.rooms (
  id text PRIMARY KEY,
  building_id text NOT NULL,
  floor_id text NOT NULL,
  floor_level integer NOT NULL,
  source_record_id text NOT NULL UNIQUE REFERENCES quasar.source_records(id) ON DELETE RESTRICT,
  room_no text NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  wing text NOT NULL,
  polygon jsonb NOT NULL CHECK (jsonb_typeof(polygon) = 'array' AND jsonb_array_length(polygon) >= 3),
  door jsonb NOT NULL CHECK (jsonb_typeof(door) = 'array' AND jsonb_array_length(door) = 2),
  drawing_area double precision CHECK (drawing_area >= 0 AND drawing_area < 'Infinity'::float8),
  schedule_type text,
  schedule_area double precision CHECK (schedule_area >= 0 AND schedule_area < 'Infinity'::float8),
  department_raw text,
  traced_area double precision NOT NULL CHECK (traced_area >= 0 AND traced_area < 'Infinity'::float8),
  status text NOT NULL CHECK (status IN ('cross-checked','drawing-only','conflict','surveyed')),
  note text,
  source_page integer NOT NULL CHECK (source_page > 0),
  FOREIGN KEY (floor_id, building_id, floor_level) REFERENCES quasar.floors(id, building_id, level) ON DELETE RESTRICT,
  UNIQUE (id, building_id, floor_id, floor_level)
);
CREATE INDEX rooms_floor_idx ON quasar.rooms(floor_id);
CREATE INDEX rooms_status_idx ON quasar.rooms(status);
CREATE TABLE quasar.unlocated_spaces (
  id text PRIMARY KEY,
  campus_id text NOT NULL REFERENCES quasar.campuses(id) ON DELETE RESTRICT,
  source_record_id text NOT NULL UNIQUE REFERENCES quasar.source_records(id) ON DELETE RESTRICT,
  room_no text NOT NULL,
  schedule_type text NOT NULL,
  schedule_area double precision NOT NULL CHECK (schedule_area >= 0 AND schedule_area < 'Infinity'::float8),
  UNIQUE (campus_id, room_no)
);
CREATE TABLE quasar.vertical_cores (
  id text PRIMARY KEY,
  building_id text NOT NULL REFERENCES quasar.buildings(id) ON DELETE RESTRICT,
  source_record_id text NOT NULL UNIQUE REFERENCES quasar.source_records(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('stair','lift','external_stair')),
  routable boolean NOT NULL DEFAULT false,
  geometry jsonb NOT NULL CHECK (jsonb_typeof(geometry) = 'object'),
  UNIQUE (id, building_id),
  UNIQUE (id, building_id, kind)
);
CREATE TABLE quasar.vertical_core_landings (
  core_id text NOT NULL,
  building_id text NOT NULL,
  floor_id text NOT NULL,
  floor_level integer NOT NULL,
  PRIMARY KEY (core_id, floor_id),
  UNIQUE (core_id, building_id, floor_id, floor_level),
  FOREIGN KEY (core_id, building_id) REFERENCES quasar.vertical_cores(id, building_id) ON DELETE RESTRICT,
  FOREIGN KEY (floor_id, building_id, floor_level) REFERENCES quasar.floors(id, building_id, level) ON DELETE RESTRICT
);
CREATE TABLE quasar.nav_nodes (
  id text PRIMARY KEY,
  building_id text NOT NULL,
  floor_id text NOT NULL,
  floor_level integer NOT NULL,
  source_record_id text NOT NULL UNIQUE REFERENCES quasar.source_records(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('corridor','entrance','ramp-entrance','destination','stair','lift')),
  x double precision NOT NULL CHECK (x > '-Infinity'::float8 AND x < 'Infinity'::float8),
  z double precision NOT NULL CHECK (z > '-Infinity'::float8 AND z < 'Infinity'::float8),
  room_id text,
  core_id text,
  core_kind text,
  FOREIGN KEY (floor_id, building_id, floor_level) REFERENCES quasar.floors(id, building_id, level) ON DELETE RESTRICT,
  FOREIGN KEY (room_id, building_id, floor_id, floor_level) REFERENCES quasar.rooms(id, building_id, floor_id, floor_level) ON DELETE RESTRICT,
  FOREIGN KEY (core_id, building_id, core_kind) REFERENCES quasar.vertical_cores(id, building_id, kind) ON DELETE RESTRICT,
  FOREIGN KEY (core_id, building_id, floor_id, floor_level) REFERENCES quasar.vertical_core_landings(core_id, building_id, floor_id, floor_level) ON DELETE RESTRICT,
  CHECK ((kind = 'destination') = (room_id IS NOT NULL)),
  CHECK ((kind = 'lift' AND core_id IS NOT NULL AND core_kind = 'lift')
    OR (kind = 'stair' AND core_id IS NOT NULL AND core_kind IN ('stair','external_stair'))
    OR (kind NOT IN ('lift','stair') AND core_id IS NULL AND core_kind IS NULL)),
  CHECK ((core_id IS NULL) = (core_kind IS NULL)),
  UNIQUE (id, building_id, floor_id, floor_level),
  UNIQUE (id, building_id, floor_id, floor_level, core_id, core_kind)
);
CREATE INDEX nav_nodes_floor_idx ON quasar.nav_nodes(floor_id);
CREATE INDEX nav_nodes_room_idx ON quasar.nav_nodes(room_id);
CREATE TABLE quasar.nav_edges (
  id text PRIMARY KEY,
  source_record_id text NOT NULL UNIQUE REFERENCES quasar.source_records(id) ON DELETE RESTRICT,
  building_id text NOT NULL,
  node_a_id text NOT NULL,
  floor_a_id text NOT NULL,
  level_a integer NOT NULL,
  node_b_id text NOT NULL,
  floor_b_id text NOT NULL,
  level_b integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('corridor','door','stair','lift')),
  core_id text,
  core_kind text,
  distance_m double precision NOT NULL CHECK (distance_m >= 0 AND distance_m < 'Infinity'::float8),
  accessible boolean NOT NULL,
  via_present boolean NOT NULL,
  FOREIGN KEY (node_a_id, building_id, floor_a_id, level_a) REFERENCES quasar.nav_nodes(id, building_id, floor_id, floor_level) ON DELETE RESTRICT,
  FOREIGN KEY (node_b_id, building_id, floor_b_id, level_b) REFERENCES quasar.nav_nodes(id, building_id, floor_id, floor_level) ON DELETE RESTRICT,
  FOREIGN KEY (node_a_id, building_id, floor_a_id, level_a, core_id, core_kind) REFERENCES quasar.nav_nodes(id, building_id, floor_id, floor_level, core_id, core_kind) ON DELETE RESTRICT,
  FOREIGN KEY (node_b_id, building_id, floor_b_id, level_b, core_id, core_kind) REFERENCES quasar.nav_nodes(id, building_id, floor_id, floor_level, core_id, core_kind) ON DELETE RESTRICT,
  CHECK (node_a_id <> node_b_id),
  CHECK ((kind IN ('corridor','door') AND floor_a_id = floor_b_id AND level_a = level_b AND core_id IS NULL AND core_kind IS NULL)
    OR (kind = 'stair' AND abs(level_a - level_b) = 1 AND core_id IS NOT NULL AND core_kind IN ('stair','external_stair'))
    OR (kind = 'lift' AND abs(level_a - level_b) = 1 AND core_id IS NOT NULL AND core_kind = 'lift')),
  CHECK ((core_id IS NULL) = (core_kind IS NULL))
);
CREATE UNIQUE INDEX nav_edges_undirected_key ON quasar.nav_edges(kind, (least(node_a_id,node_b_id)), (greatest(node_a_id,node_b_id)));
CREATE INDEX nav_edges_node_a_idx ON quasar.nav_edges(node_a_id);
CREATE INDEX nav_edges_node_b_idx ON quasar.nav_edges(node_b_id);
CREATE TABLE quasar.nav_edge_via_points (
  edge_id text NOT NULL REFERENCES quasar.nav_edges(id) ON DELETE CASCADE,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  x double precision NOT NULL CHECK (x > '-Infinity'::float8 AND x < 'Infinity'::float8),
  z double precision NOT NULL CHECK (z > '-Infinity'::float8 AND z < 'Infinity'::float8),
  PRIMARY KEY (edge_id, ordinal)
);
CREATE TABLE quasar.media_assets (
  id text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{64}$'),
  format text NOT NULL CHECK (format = 'jpeg'),
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0),
  content bytea NOT NULL,
  byte_length integer NOT NULL CHECK (byte_length = octet_length(content))
);
CREATE TABLE quasar.floor_asset_variants (
  floor_id text NOT NULL REFERENCES quasar.floors(id) ON DELETE RESTRICT,
  variant text NOT NULL CHECK (variant IN ('embedded_registered','overlay_sheet')),
  asset_id text NOT NULL REFERENCES quasar.media_assets(id) ON DELETE RESTRICT,
  source_name text NOT NULL,
  PRIMARY KEY (floor_id, variant)
);
CREATE INDEX floor_asset_variants_asset_idx ON quasar.floor_asset_variants(asset_id);
