-- QUASAR 5.0 — Phase 6 Additive Migration: QR Identities, Room Aliases & Visitor Profiles
-- Target database: quasar_dev | Schema: quasar | Owner: quasar_owner

CREATE TABLE IF NOT EXISTS quasar.room_aliases (
  id text PRIMARY KEY,
  room_id text NOT NULL REFERENCES quasar.rooms(id) ON DELETE CASCADE,
  alias text NOT NULL UNIQUE CHECK (length(btrim(alias)) > 0),
  source text NOT NULL DEFAULT 'legacy',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_aliases_room_idx ON quasar.room_aliases(room_id);

CREATE TABLE IF NOT EXISTS quasar.qr_identities (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (length(btrim(code)) > 0),
  label text NOT NULL CHECK (length(btrim(label)) > 0),
  target_type text NOT NULL CHECK (target_type IN ('room','entrance','event_venue','custom')),
  room_id text NULL REFERENCES quasar.rooms(id) ON DELETE RESTRICT,
  entrance_node_id text NULL,
  entrance_kind text GENERATED ALWAYS AS ('entrance'::text) STORED,
  event_venue_id text NULL REFERENCES quasar.event_venues(id) ON DELETE RESTRICT,
  custom_path text NULL CHECK (custom_path IS NULL OR custom_path ~ '^/[a-zA-Z0-9/_-]{1,120}$'),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (entrance_node_id, entrance_kind)
    REFERENCES quasar.nav_nodes(id, kind) MATCH SIMPLE ON DELETE RESTRICT,
  CHECK (
    (target_type = 'room' AND room_id IS NOT NULL AND entrance_node_id IS NULL AND event_venue_id IS NULL AND custom_path IS NULL)
    OR (target_type = 'entrance' AND room_id IS NULL AND entrance_node_id IS NOT NULL AND event_venue_id IS NULL AND custom_path IS NULL)
    OR (target_type = 'event_venue' AND room_id IS NULL AND entrance_node_id IS NULL AND event_venue_id IS NOT NULL AND custom_path IS NULL)
    OR (target_type = 'custom' AND room_id IS NULL AND entrance_node_id IS NULL AND event_venue_id IS NULL AND custom_path IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS quasar.visitor_profiles (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (length(btrim(slug)) > 0),
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  subtitle text NOT NULL,
  recommended_entry_node_id text NULL REFERENCES quasar.nav_nodes(id) ON DELETE SET NULL,
  accessible_default boolean NOT NULL DEFAULT false,
  checklist_json jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(checklist_json) = 'array'),
  highlights_json jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(highlights_json) = 'array'),
  sort_order integer NOT NULL DEFAULT 0
);
