-- Phase 4 additive migration: Administration, authentication, sessions, revisions,
-- append-only audit log, serialized outbox, and floor-asset review tables.
-- Target schema: `quasar` (preserves all 15 Phase 1 campus baseline tables untouched).
-- Apply as `quasar_owner` (via `SET ROLE quasar_owner;`) with `--single-transaction -v ON_ERROR_STOP=1`.
-- Security roles/grants/SECURITY DEFINER procedures are applied separately in
-- `backend/database/security/07_phase4_security.sql`.

-- 1. Non-destructive operational columns on existing Phase 1 tables.
ALTER TABLE quasar.rooms
  ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'open'
    CHECK (availability IN ('open','restricted','closed','maintenance')),
  ADD COLUMN IF NOT EXISTS is_visitor_visible boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN IF NOT EXISTS edited_by_admin boolean NOT NULL DEFAULT false;

ALTER TABLE quasar.floors
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1 CHECK (version > 0);

-- 2. Admin users (credentials never exposed via table-wide app SELECT).
CREATE TABLE IF NOT EXISTS quasar.admin_users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND length(email) >= 3 AND length(email) <= 254),
  display_name text NOT NULL CHECK (length(btrim(display_name)) > 0 AND length(display_name) <= 120),
  password_hash text NOT NULL CHECK (length(password_hash) >= 20),
  role text NOT NULL CHECK (role IN ('super_admin','campus_editor','event_manager','facilities_ops','viewer')),
  is_active boolean NOT NULL DEFAULT true,
  failed_login_count integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until timestamptz NULL,
  last_login_at timestamptz NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Opaque revocable sessions (stores only keyed HMAC-SHA256 digests, never raw bearer tokens).
CREATE TABLE IF NOT EXISTS quasar.admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES quasar.admin_users(id) ON DELETE CASCADE,
  token_key_id text NOT NULL CHECK (length(btrim(token_key_id)) > 0),
  token_hmac_sha256 char(64) NOT NULL CHECK (token_hmac_sha256 ~ '^[0-9a-f]{64}$'),
  csrf_hmac_sha256 char(64) NOT NULL CHECK (csrf_hmac_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  idle_expires_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz NULL,
  UNIQUE (token_key_id, token_hmac_sha256),
  CHECK (idle_expires_at <= expires_at)
);
CREATE INDEX IF NOT EXISTS admin_sessions_user_active_idx
  ON quasar.admin_sessions(user_id, revoked_at, expires_at);

-- 4. Domain revisions (all 8 authoritative Q04 domains).
CREATE TABLE IF NOT EXISTS quasar.data_revisions (
  domain text PRIMARY KEY,
  revision bigint NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO quasar.data_revisions(domain, revision) VALUES
  ('campus', 1),
  ('directory', 1),
  ('map', 1),
  ('navigation', 1),
  ('conditions', 1),
  ('events', 1),
  ('announcements', 1),
  ('identity', 1)
ON CONFLICT (domain) DO NOTHING;

-- 5. Runtime append-only audit log.
CREATE TABLE IF NOT EXISTS quasar.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_admin_id text NOT NULL REFERENCES quasar.admin_users(id) ON DELETE RESTRICT,
  domain text NOT NULL REFERENCES quasar.data_revisions(domain) ON DELETE RESTRICT,
  entity_type text NOT NULL CHECK (length(btrim(entity_type)) > 0),
  entity_id text NOT NULL CHECK (length(btrim(entity_id)) > 0),
  action text NOT NULL CHECK (length(btrim(action)) > 0),
  revision bigint NOT NULL CHECK (revision > 0),
  details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON quasar.audit_logs(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON quasar.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON quasar.audit_logs(actor_admin_id);

-- 6. Serialized transactional outbox counter & durable event table (Q04 architecture).
CREATE TABLE IF NOT EXISTS quasar.outbox_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton IS TRUE),
  last_event_id bigint NOT NULL CHECK (last_event_id >= 0),
  first_retained_id bigint NOT NULL CHECK (first_retained_id >= 1 AND first_retained_id - 1 <= last_event_id)
);
INSERT INTO quasar.outbox_state(singleton, last_event_id, first_retained_id)
VALUES (true, 0, 1)
ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS quasar.outbox_events (
  id bigint PRIMARY KEY,
  domain text NOT NULL REFERENCES quasar.data_revisions(domain) ON DELETE RESTRICT,
  revision bigint NOT NULL CHECK (revision > 0),
  entity_type text NOT NULL CHECK (length(btrim(entity_type)) > 0),
  entity_id text NOT NULL CHECK (length(btrim(entity_id)) > 0),
  action text NOT NULL CHECK (length(btrim(action)) > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS outbox_events_created_at_idx ON quasar.outbox_events(created_at);

CREATE OR REPLACE FUNCTION quasar.reject_counter_key_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.singleton IS DISTINCT FROM OLD.singleton THEN
    RAISE EXCEPTION 'outbox singleton is immutable';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION quasar.reject_counter_key_change() OWNER TO quasar_owner;
DROP TRIGGER IF EXISTS outbox_counter_guard ON quasar.outbox_state;
CREATE TRIGGER outbox_counter_guard
  BEFORE UPDATE OR DELETE ON quasar.outbox_state
  FOR EACH ROW EXECUTE FUNCTION quasar.reject_counter_key_change();

-- 7. Append-only floor-asset visual review evidence & canonical selections (kept unseeded).
--    References Phase 1 `quasar.floor_asset_variants(floor_id, variant)`.
CREATE TABLE IF NOT EXISTS quasar.floor_asset_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  floor_id text NOT NULL,
  variant text NOT NULL CHECK (variant IN ('embedded_registered','overlay_sheet')),
  embedded_sha256 char(64) NOT NULL CHECK (embedded_sha256 ~ '^[0-9a-f]{64}$'),
  overlay_sha256 char(64) NOT NULL CHECK (overlay_sha256 ~ '^[0-9a-f]{64}$'),
  reviewer_admin_id text NOT NULL REFERENCES quasar.admin_users(id) ON DELETE RESTRICT,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  visual_result text NOT NULL CHECK (visual_result IN ('pass','fail')),
  corner_alignment text NOT NULL CHECK (corner_alignment IN ('pass','fail')),
  decision text NOT NULL CHECK (decision IN ('approved','rejected')),
  rationale text NOT NULL CHECK (length(btrim(rationale)) > 0),
  evidence_ref text NOT NULL CHECK (length(btrim(evidence_ref)) > 0),
  FOREIGN KEY (floor_id, variant) REFERENCES quasar.floor_asset_variants(floor_id, variant) ON DELETE RESTRICT,
  CHECK (decision <> 'approved' OR (visual_result = 'pass' AND corner_alignment = 'pass')),
  UNIQUE (id, floor_id, variant, decision)
);

CREATE TABLE IF NOT EXISTS quasar.floor_asset_selections (
  floor_id text PRIMARY KEY,
  variant text NOT NULL,
  review_id uuid NOT NULL,
  review_decision text NOT NULL DEFAULT 'approved' CHECK (review_decision = 'approved'),
  selected_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (floor_id, variant) REFERENCES quasar.floor_asset_variants(floor_id, variant) ON DELETE RESTRICT,
  FOREIGN KEY (review_id, floor_id, variant, review_decision)
    REFERENCES quasar.floor_asset_reviews(id, floor_id, variant, decision) ON DELETE RESTRICT
);

CREATE OR REPLACE FUNCTION quasar.verify_floor_review_hashes()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, quasar, pg_temp AS $$
DECLARE
  v_embedded char(64);
  v_overlay char(64);
BEGIN
  SELECT asset_id INTO v_embedded
  FROM quasar.floor_asset_variants
  WHERE floor_id = NEW.floor_id AND variant = 'embedded_registered';

  SELECT asset_id INTO v_overlay
  FROM quasar.floor_asset_variants
  WHERE floor_id = NEW.floor_id AND variant = 'overlay_sheet';

  IF v_embedded IS NULL OR v_overlay IS NULL
     OR v_embedded <> NEW.embedded_sha256
     OR v_overlay <> NEW.overlay_sha256 THEN
    RAISE EXCEPTION 'review must bind both source hashes for the selected floor';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION quasar.verify_floor_review_hashes() OWNER TO quasar_owner;
DROP TRIGGER IF EXISTS floor_review_hashes_guard ON quasar.floor_asset_reviews;
CREATE TRIGGER floor_review_hashes_guard
  BEFORE INSERT ON quasar.floor_asset_reviews
  FOR EACH ROW EXECUTE FUNCTION quasar.verify_floor_review_hashes();

CREATE OR REPLACE FUNCTION quasar.reject_floor_review_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'floor asset review evidence is append-only';
END $$;
ALTER FUNCTION quasar.reject_floor_review_mutation() OWNER TO quasar_owner;
DROP TRIGGER IF EXISTS floor_asset_reviews_append_only ON quasar.floor_asset_reviews;
CREATE TRIGGER floor_asset_reviews_append_only
  BEFORE UPDATE OR DELETE ON quasar.floor_asset_reviews
  FOR EACH ROW EXECUTE FUNCTION quasar.reject_floor_review_mutation();
