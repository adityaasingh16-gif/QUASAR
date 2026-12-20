-- QUASAR 5.0 — Phase 5 Additive Migration: Events, Temporary Conditions & Announcements
-- Target database: quasar_dev | Schema: quasar | Owner: quasar_owner

-- 1. Finite float8 helper & missing composite unique keys on baseline tables.
CREATE OR REPLACE FUNCTION quasar.quasar_is_finite_float8(v double precision)
RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog
AS $$
  SELECT v = v AND v <> 'Infinity'::float8 AND v <> '-Infinity'::float8;
$$;
ALTER FUNCTION quasar.quasar_is_finite_float8(double precision) OWNER TO quasar_owner;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE connamespace = 'quasar'::regnamespace
      AND conrelid = 'quasar.nav_nodes'::regclass
      AND conname = 'nav_nodes_id_kind_key'
  ) THEN
    ALTER TABLE quasar.nav_nodes ADD CONSTRAINT nav_nodes_id_kind_key UNIQUE (id, kind);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE connamespace = 'quasar'::regnamespace
      AND conrelid = 'quasar.vertical_cores'::regclass
      AND conname = 'vertical_cores_id_kind_key'
  ) THEN
    ALTER TABLE quasar.vertical_cores ADD CONSTRAINT vertical_cores_id_kind_key UNIQUE (id, kind);
  END IF;
END $$;

-- 2. Events & delegated event-manager assignments.
CREATE TABLE IF NOT EXISTS quasar.events (
  id text PRIMARY KEY,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  description text NULL,
  created_by text NOT NULL REFERENCES quasar.admin_users(id) ON DELETE RESTRICT,
  owner_admin_id text NOT NULL REFERENCES quasar.admin_users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','active','expired','cancelled')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_lifecycle_idx ON quasar.events(status, starts_at, ends_at);

CREATE TABLE IF NOT EXISTS quasar.event_manager_assignments (
  event_id text NOT NULL REFERENCES quasar.events(id) ON DELETE CASCADE,
  manager_admin_id text NOT NULL REFERENCES quasar.admin_users(id) ON DELETE RESTRICT,
  assigned_by text NOT NULL REFERENCES quasar.admin_users(id) ON DELETE RESTRICT,
  active boolean NOT NULL DEFAULT true,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz NULL,
  PRIMARY KEY (event_id, manager_admin_id),
  CHECK ((active AND revoked_at IS NULL) OR (NOT active AND revoked_at IS NOT NULL))
);

-- 3. Event venues & temporary event navigation graph (composite-FK + deferred venue<->node reciprocity).
CREATE TABLE IF NOT EXISTS quasar.event_venues (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES quasar.events(id) ON DELETE CASCADE,
  building_id text NOT NULL,
  floor_id text NOT NULL,
  floor_level integer NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  category text NOT NULL DEFAULT 'stall',
  description text NULL,
  room_id text NULL,
  event_node_id text NULL,
  CHECK ((room_id IS NOT NULL) <> (event_node_id IS NOT NULL)),
  FOREIGN KEY (floor_id, building_id, floor_level)
    REFERENCES quasar.floors(id, building_id, level) ON DELETE RESTRICT,
  FOREIGN KEY (room_id, building_id, floor_id, floor_level)
    REFERENCES quasar.rooms(id, building_id, floor_id, floor_level) ON DELETE RESTRICT,
  UNIQUE (event_id, id),
  UNIQUE (event_id, event_node_id)
);

CREATE TABLE IF NOT EXISTS quasar.event_nav_nodes (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES quasar.events(id) ON DELETE CASCADE,
  building_id text NOT NULL,
  floor_id text NOT NULL,
  floor_level integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('event_venue','event_junction')),
  venue_id text NULL,
  x float8 NOT NULL CHECK (quasar.quasar_is_finite_float8(x)),
  z float8 NOT NULL CHECK (quasar.quasar_is_finite_float8(z)),
  CHECK ((kind = 'event_venue' AND venue_id IS NOT NULL) OR (kind = 'event_junction' AND venue_id IS NULL)),
  FOREIGN KEY (floor_id, building_id, floor_level)
    REFERENCES quasar.floors(id, building_id, level) ON DELETE RESTRICT,
  FOREIGN KEY (event_id, venue_id)
    REFERENCES quasar.event_venues(event_id, id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  UNIQUE (event_id, id),
  UNIQUE (event_id, id, building_id, floor_id, floor_level),
  UNIQUE (event_id, venue_id)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE connamespace = 'quasar'::regnamespace
      AND conrelid = 'quasar.event_venues'::regclass
      AND conname = 'event_venue_node_fk'
  ) THEN
    ALTER TABLE quasar.event_venues
      ADD CONSTRAINT event_venue_node_fk
      FOREIGN KEY (event_id, event_node_id, building_id, floor_id, floor_level)
      REFERENCES quasar.event_nav_nodes(event_id, id, building_id, floor_id, floor_level)
      ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS quasar.event_nav_edges (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES quasar.events(id) ON DELETE CASCADE,
  a_kind text NOT NULL CHECK (a_kind IN ('permanent','event')),
  a_perm_id text NULL,
  a_event_id text NULL,
  a_building_id text NOT NULL,
  a_floor_id text NOT NULL,
  a_floor_level integer NOT NULL,
  b_kind text NOT NULL CHECK (b_kind IN ('permanent','event')),
  b_perm_id text NULL,
  b_event_id text NULL,
  b_building_id text NOT NULL,
  b_floor_id text NOT NULL,
  b_floor_level integer NOT NULL,
  a_key text GENERATED ALWAYS AS (CASE WHEN a_kind = 'permanent' THEN 'P:' || a_perm_id ELSE 'E:' || a_event_id END) STORED,
  b_key text GENERATED ALWAYS AS (CASE WHEN b_kind = 'permanent' THEN 'P:' || b_perm_id ELSE 'E:' || b_event_id END) STORED,
  distance_m float8 NOT NULL CHECK (quasar.quasar_is_finite_float8(distance_m) AND distance_m >= 0),
  via_json jsonb NULL CHECK (via_json IS NULL OR jsonb_typeof(via_json) = 'array'),
  CHECK ((a_kind = 'permanent' AND a_perm_id IS NOT NULL AND a_event_id IS NULL) OR (a_kind = 'event' AND a_perm_id IS NULL AND a_event_id IS NOT NULL)),
  CHECK ((b_kind = 'permanent' AND b_perm_id IS NOT NULL AND b_event_id IS NULL) OR (b_kind = 'event' AND b_perm_id IS NULL AND b_event_id IS NOT NULL)),
  CHECK ((a_kind = 'permanent' AND b_kind = 'event') OR (a_kind = 'event' AND b_kind = 'permanent') OR (a_kind = 'event' AND b_kind = 'event' AND a_event_id <> b_event_id)),
  CHECK (a_building_id = b_building_id AND a_floor_id = b_floor_id AND a_floor_level = b_floor_level),
  FOREIGN KEY (a_perm_id, a_building_id, a_floor_id, a_floor_level)
    REFERENCES quasar.nav_nodes(id, building_id, floor_id, floor_level) ON DELETE RESTRICT,
  FOREIGN KEY (b_perm_id, b_building_id, b_floor_id, b_floor_level)
    REFERENCES quasar.nav_nodes(id, building_id, floor_id, floor_level) ON DELETE RESTRICT,
  FOREIGN KEY (event_id, a_event_id, a_building_id, a_floor_id, a_floor_level)
    REFERENCES quasar.event_nav_nodes(event_id, id, building_id, floor_id, floor_level) ON DELETE CASCADE,
  FOREIGN KEY (event_id, b_event_id, b_building_id, b_floor_id, b_floor_level)
    REFERENCES quasar.event_nav_nodes(event_id, id, building_id, floor_id, floor_level) ON DELETE CASCADE,
  UNIQUE (event_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS event_edges_undirected_uq
  ON quasar.event_nav_edges (event_id, (LEAST(a_key, b_key)), (GREATEST(a_key, b_key)));

-- 4. Typed temporary conditions (closures, outages, diversions).
CREATE TABLE IF NOT EXISTS quasar.temporary_conditions (
  id text PRIMARY KEY,
  event_id text NULL REFERENCES quasar.events(id) ON DELETE CASCADE,
  condition_type text NOT NULL CHECK (condition_type IN ('closure','lift_outage','stair_closure','ramp_closure','diversion')),
  room_id text NULL REFERENCES quasar.rooms(id) ON DELETE RESTRICT,
  edge_id text NULL REFERENCES quasar.nav_edges(id) ON DELETE RESTRICT,
  node_id text NULL,
  node_kind text NULL,
  core_id text NULL,
  core_kind text NULL,
  event_node_id text NULL,
  event_edge_id text NULL,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  reason text NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','active','expired','cancelled')),
  effective_start timestamptz NOT NULL,
  effective_end timestamptz NOT NULL CHECK (effective_end > effective_start),
  created_by text NOT NULL REFERENCES quasar.admin_users(id) ON DELETE RESTRICT,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (node_id, node_kind) REFERENCES quasar.nav_nodes(id, kind) ON DELETE RESTRICT,
  FOREIGN KEY (core_id, core_kind) REFERENCES quasar.vertical_cores(id, kind) ON DELETE RESTRICT,
  FOREIGN KEY (event_id, event_node_id) REFERENCES quasar.event_nav_nodes(event_id, id) ON DELETE CASCADE,
  FOREIGN KEY (event_id, event_edge_id) REFERENCES quasar.event_nav_edges(event_id, id) ON DELETE CASCADE,
  CHECK (
    (condition_type = 'lift_outage' AND core_id IS NOT NULL AND core_kind = 'lift' AND num_nonnulls(room_id, edge_id, node_id, event_node_id, event_edge_id) = 0)
    OR (condition_type = 'stair_closure' AND core_id IS NOT NULL AND core_kind IN ('stair','external_stair') AND num_nonnulls(room_id, edge_id, node_id, event_node_id, event_edge_id) = 0)
    OR (condition_type = 'ramp_closure' AND node_id IS NOT NULL AND node_kind = 'ramp-entrance' AND num_nonnulls(room_id, edge_id, core_id, event_node_id, event_edge_id) = 0)
    OR (condition_type IN ('closure','diversion') AND num_nonnulls(room_id, edge_id, node_id, event_node_id, event_edge_id) = 1 AND core_id IS NULL AND core_kind IS NULL AND (
      (event_id IS NOT NULL AND num_nonnulls(event_node_id, event_edge_id) = 1 AND num_nonnulls(room_id, edge_id, node_id) = 0)
      OR (event_id IS NULL AND event_node_id IS NULL AND event_edge_id IS NULL)
    ))
  )
);
CREATE INDEX IF NOT EXISTS temporary_conditions_lifecycle_idx
  ON quasar.temporary_conditions(status, effective_start, effective_end);

-- 5. Campus & event announcements.
CREATE TABLE IF NOT EXISTS quasar.announcements (
  id text PRIMARY KEY,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  body text NOT NULL CHECK (length(btrim(body)) > 0),
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info','notice','warning','urgent')),
  floor_level integer NULL,
  event_id text NULL REFERENCES quasar.events(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','active','expired','cancelled')),
  effective_start timestamptz NOT NULL,
  effective_end timestamptz NOT NULL CHECK (effective_end > effective_start),
  created_by text NOT NULL REFERENCES quasar.admin_users(id) ON DELETE RESTRICT,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS announcements_lifecycle_idx
  ON quasar.announcements(status, effective_start, effective_end);
