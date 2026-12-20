-- QUASAR 5.0 — Phase 7 Additive Migration: Research, Usability Testing & Anonymized Analytics
-- Target database: quasar_dev | Schema: quasar | Owner: quasar_owner

CREATE TABLE IF NOT EXISTS quasar.research_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_type text NOT NULL CHECK (length(btrim(participant_type)) > 0),
  scenario text NOT NULL CHECK (length(btrim(scenario)) > 0),
  outcome text NOT NULL CHECK (outcome IN ('completed','assisted','abandoned','blocked')),
  duration_seconds integer NULL CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  notes text NOT NULL,
  floor_level integer NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS research_observations_created_idx ON quasar.research_observations(created_at DESC);

CREATE TABLE IF NOT EXISTS quasar.usability_test_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_slug text NOT NULL CHECK (length(btrim(persona_slug)) > 0),
  task_name text NOT NULL CHECK (length(btrim(task_name)) > 0),
  success boolean NOT NULL,
  sus_score integer NULL CHECK (sus_score IS NULL OR (sus_score >= 0 AND sus_score <= 100)),
  feedback text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usability_test_sessions_created_idx ON quasar.usability_test_sessions(created_at DESC);

CREATE TABLE IF NOT EXISTS quasar.analytics_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_name text NOT NULL CHECK (event_name IN ('route_computed','qr_resolved','search_executed','floor_viewed','accessibility_toggled','event_viewed')),
  floor_level integer NULL,
  target_type text NULL,
  accessible boolean NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS analytics_events_name_created_idx ON quasar.analytics_events(event_name, created_at DESC);
