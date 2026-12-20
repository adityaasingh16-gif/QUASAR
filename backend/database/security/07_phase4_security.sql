-- QUASAR 5.0 — Phase 4 Database Security Procedures & Grants: 07_phase4_security.sql
-- Preserves the established Q04 architecture in schema `quasar` (`quasar_dev`):
--   * NOLOGIN owner (`quasar_owner`, or dedicated `quasar_outbox_owner`/`quasar_mutation_owner` if created by admin).
--   * SECURITY DEFINER procedures with fixed `search_path = pg_catalog, quasar, pg_temp`.
--   * Schema-qualified table references; no dynamic SQL.
--   * PUBLIC and `quasar_app` denied direct DML and internal append/record execution.
--   * `quasar_app` receives NO direct SELECT on `quasar.admin_users.password_hash`.
-- Executable as `quasar_owner` (via `quasar_migrator_login`) or cluster admin (`-U postgres`).

-- 1. Restricted serialized outbox allocator (callable ONLY by owner, NEVER by PUBLIC or `quasar_app`).
CREATE OR REPLACE FUNCTION quasar.append_outbox_batch(p_events jsonb)
RETURNS TABLE(first_event_id bigint, last_event_id bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  n integer;
  old_id bigint;
  new_id bigint;
  item jsonb;
  d text;
  r bigint;
BEGIN
  IF jsonb_typeof(p_events) <> 'array' OR jsonb_array_length(p_events) < 1 OR jsonb_array_length(p_events) > 100 THEN
    RAISE EXCEPTION 'batch must contain 1..100 events';
  END IF;
  n := jsonb_array_length(p_events);
  FOR item IN SELECT value FROM jsonb_array_elements(p_events) LOOP
    IF jsonb_typeof(item) <> 'object'
       OR NOT (item ?& ARRAY['domain','revision','entity_type','entity_id','action','payload'])
       OR jsonb_typeof(item->'payload') <> 'object'
       OR item->>'domain' NOT IN ('campus','directory','map','navigation','conditions','events','announcements','identity')
       OR COALESCE(item->>'entity_type', '') = ''
       OR COALESCE(item->>'entity_id', '') = ''
       OR COALESCE(item->>'action', '') = '' THEN
      RAISE EXCEPTION 'invalid outbox item';
    END IF;
    d := item->>'domain';
    r := (item->>'revision')::bigint;
    IF NOT EXISTS (SELECT 1 FROM quasar.data_revisions WHERE domain = d AND revision = r) THEN
      RAISE EXCEPTION 'revision does not match current domain revision';
    END IF;
  END LOOP;

  SELECT s.last_event_id INTO old_id FROM quasar.outbox_state s WHERE singleton FOR UPDATE;
  IF NOT FOUND OR old_id > 9223372036854775807 - n THEN
    RAISE EXCEPTION 'outbox counter missing or exhausted';
  END IF;
  UPDATE quasar.outbox_state s
    SET last_event_id = s.last_event_id + n
    WHERE singleton
    RETURNING s.last_event_id INTO new_id;

  INSERT INTO quasar.outbox_events(id, domain, revision, entity_type, entity_id, action, payload)
  SELECT old_id + e.ord,
         e.value->>'domain',
         (e.value->>'revision')::bigint,
         e.value->>'entity_type',
         e.value->>'entity_id',
         e.value->>'action',
         e.value->'payload'
  FROM jsonb_array_elements(p_events) WITH ORDINALITY e(value, ord);

  PERFORM pg_catalog.pg_notify('quasar_outbox', 'wake');
  first_event_id := old_id + 1;
  last_event_id := new_id;
  RETURN NEXT;
END $$;
ALTER FUNCTION quasar.append_outbox_batch(jsonb) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.append_outbox_batch(jsonb) FROM PUBLIC, quasar_app;

-- 2. Internal atomic revision + audit + outbox helper (callable ONLY by owner, NEVER by PUBLIC or `quasar_app`).
CREATE OR REPLACE FUNCTION quasar.record_mutation(
  p_actor text, p_domain text, p_entity_type text, p_entity_id text, p_action text, p_detail jsonb
)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_revision bigint;
BEGIN
  UPDATE quasar.data_revisions SET revision = revision + 1, updated_at = now()
    WHERE domain = p_domain
    RETURNING revision INTO v_revision;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown revision domain';
  END IF;
  INSERT INTO quasar.audit_logs(actor_admin_id, domain, entity_type, entity_id, action, revision, details)
    VALUES (p_actor, p_domain, p_entity_type, p_entity_id, p_action, v_revision, p_detail);
  PERFORM quasar.append_outbox_batch(jsonb_build_array(jsonb_build_object(
    'domain', p_domain, 'revision', v_revision, 'entity_type', p_entity_type,
    'entity_id', p_entity_id, 'action', p_action, 'payload', p_detail
  )));
  RETURN v_revision;
END $$;
ALTER FUNCTION quasar.record_mutation(text, text, text, text, text, jsonb) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.record_mutation(text, text, text, text, text, jsonb) FROM PUBLIC, quasar_app;

-- 3. Authentication & session procedures (prevent exposing `password_hash` or direct session DML).
CREATE OR REPLACE FUNCTION quasar.auth_lookup_login(p_email text)
RETURNS TABLE(
  id text, email text, display_name text, password_hash text, role text,
  is_active boolean, failed_login_count integer, locked_until timestamptz
)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
  SELECT u.id, u.email, u.display_name, u.password_hash, u.role,
         u.is_active, u.failed_login_count, u.locked_until
  FROM quasar.admin_users u
  WHERE u.email = lower(btrim(p_email))
  LIMIT 1;
$$;
ALTER FUNCTION quasar.auth_lookup_login(text) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.auth_lookup_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.auth_lookup_login(text) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.auth_record_login_failure(
  p_user_id text, p_lock_threshold integer, p_lock_minutes integer
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
BEGIN
  IF p_lock_threshold < 1 OR p_lock_minutes < 1 THEN
    RAISE EXCEPTION 'invalid lockout parameters';
  END IF;
  UPDATE quasar.admin_users
    SET failed_login_count = failed_login_count + 1,
        locked_until = CASE
          WHEN failed_login_count + 1 >= p_lock_threshold
          THEN now() + make_interval(mins => p_lock_minutes)
          ELSE locked_until
        END,
        updated_at = now()
    WHERE id = p_user_id;
END $$;
ALTER FUNCTION quasar.auth_record_login_failure(text, integer, integer) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.auth_record_login_failure(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.auth_record_login_failure(text, integer, integer) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.auth_create_session(
  p_user_id text, p_key_id text, p_token_hmac char(64), p_csrf_hmac char(64),
  p_idle_seconds integer, p_abs_seconds integer
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_session_id uuid;
  v_abs timestamptz;
  v_idle timestamptz;
BEGIN
  IF p_idle_seconds < 60 OR p_abs_seconds < p_idle_seconds THEN
    RAISE EXCEPTION 'invalid session ttl';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM quasar.admin_users WHERE id = p_user_id AND is_active) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  v_abs := now() + make_interval(secs => p_abs_seconds);
  v_idle := LEAST(v_abs, now() + make_interval(secs => p_idle_seconds));
  UPDATE quasar.admin_users
    SET failed_login_count = 0, locked_until = NULL, last_login_at = now(), updated_at = now()
    WHERE id = p_user_id;
  INSERT INTO quasar.admin_sessions(user_id, token_key_id, token_hmac_sha256, csrf_hmac_sha256, idle_expires_at, expires_at)
    VALUES (p_user_id, p_key_id, p_token_hmac, p_csrf_hmac, v_idle, v_abs)
    RETURNING id INTO v_session_id;
  RETURN v_session_id;
END $$;
ALTER FUNCTION quasar.auth_create_session(text, text, char, char, integer, integer) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.auth_create_session(text, text, char, char, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.auth_create_session(text, text, char, char, integer, integer) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.auth_touch_session(p_session_id uuid, p_idle_seconds integer)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
BEGIN
  UPDATE quasar.admin_sessions
    SET idle_expires_at = LEAST(expires_at, now() + make_interval(secs => p_idle_seconds))
    WHERE id = p_session_id AND revoked_at IS NULL AND expires_at > now();
END $$;
ALTER FUNCTION quasar.auth_touch_session(uuid, integer) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.auth_touch_session(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.auth_touch_session(uuid, integer) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.auth_revoke_session(p_session_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
BEGIN
  UPDATE quasar.admin_sessions
    SET revoked_at = COALESCE(revoked_at, now())
    WHERE id = p_session_id;
END $$;
ALTER FUNCTION quasar.auth_revoke_session(uuid) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.auth_revoke_session(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.auth_revoke_session(uuid) TO quasar_app;

-- 4. Domain mutation procedures (actor always derived from verified session).
CREATE OR REPLACE FUNCTION quasar.set_room_availability(
  p_actor text, p_room text, p_expected_version integer, p_status text
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_version integer;
BEGIN
  IF p_status NOT IN ('open','restricted','closed','maintenance') THEN
    RAISE EXCEPTION 'invalid room status';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM quasar.admin_users
    WHERE id = p_actor AND is_active AND role IN ('super_admin','campus_editor','facilities_ops')
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE quasar.rooms
    SET availability = p_status, edited_by_admin = true, version = version + 1
    WHERE id = p_room AND version = p_expected_version
    RETURNING version INTO v_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'missing room or stale version' USING ERRCODE = '40001';
  END IF;
  PERFORM quasar.record_mutation(
    p_actor, 'directory', 'room', p_room, 'availability_changed',
    jsonb_build_object('availability', p_status, 'version', v_version)
  );
  RETURN v_version;
END $$;
ALTER FUNCTION quasar.set_room_availability(text, text, integer, text) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.set_room_availability(text, text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.set_room_availability(text, text, integer, text) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.update_room_metadata(
  p_actor text, p_room text, p_expected_version integer,
  p_name text, p_is_visitor_visible boolean, p_status text, p_note text
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_version integer;
BEGIN
  IF p_status NOT IN ('cross-checked','drawing-only','conflict','surveyed') THEN
    RAISE EXCEPTION 'invalid verification status';
  END IF;
  IF length(btrim(p_name)) = 0 OR length(p_name) > 200 THEN
    RAISE EXCEPTION 'invalid room name';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM quasar.admin_users
    WHERE id = p_actor AND is_active AND role IN ('super_admin','campus_editor')
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE quasar.rooms
    SET name = btrim(p_name),
        is_visitor_visible = p_is_visitor_visible,
        status = p_status,
        note = p_note,
        edited_by_admin = true,
        version = version + 1
    WHERE id = p_room AND version = p_expected_version
    RETURNING version INTO v_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'missing room or stale version' USING ERRCODE = '40001';
  END IF;
  PERFORM quasar.record_mutation(
    p_actor, 'directory', 'room', p_room, 'metadata_updated',
    jsonb_build_object('name', btrim(p_name), 'isVisitorVisible', p_is_visitor_visible, 'status', p_status, 'version', v_version)
  );
  RETURN v_version;
END $$;
ALTER FUNCTION quasar.update_room_metadata(text, text, integer, text, boolean, text, text) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.update_room_metadata(text, text, integer, text, boolean, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.update_room_metadata(text, text, integer, text, boolean, text, text) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.update_admin_user_access(
  p_actor text, p_target_user text, p_expected_version integer, p_role text, p_is_active boolean
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_version integer;
BEGIN
  IF p_role NOT IN ('super_admin','campus_editor','event_manager','facilities_ops','viewer') THEN
    RAISE EXCEPTION 'invalid role';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM quasar.admin_users
    WHERE id = p_actor AND is_active AND role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE quasar.admin_users
    SET role = p_role, is_active = p_is_active, version = version + 1, updated_at = now()
    WHERE id = p_target_user AND version = p_expected_version
    RETURNING version INTO v_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'missing user or stale version' USING ERRCODE = '40001';
  END IF;
  UPDATE quasar.admin_sessions
    SET revoked_at = COALESCE(revoked_at, now())
    WHERE user_id = p_target_user AND revoked_at IS NULL;
  PERFORM quasar.record_mutation(
    p_actor, 'identity', 'admin_user', p_target_user, 'access_updated',
    jsonb_build_object('role', p_role, 'isActive', p_is_active, 'version', v_version)
  );
  RETURN v_version;
END $$;
ALTER FUNCTION quasar.update_admin_user_access(text, text, integer, text, boolean) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.update_admin_user_access(text, text, integer, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.update_admin_user_access(text, text, integer, text, boolean) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.record_floor_asset_review(
  p_actor text, p_floor_id text, p_variant text, p_embedded_sha256 char(64),
  p_overlay_sha256 char(64), p_visual_result text, p_corner_alignment text,
  p_decision text, p_rationale text, p_evidence_ref text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_review_id uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM quasar.admin_users
    WHERE id = p_actor AND is_active AND role IN ('super_admin','campus_editor')
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  INSERT INTO quasar.floor_asset_reviews(
    floor_id, variant, embedded_sha256, overlay_sha256, reviewer_admin_id,
    visual_result, corner_alignment, decision, rationale, evidence_ref
  ) VALUES (
    p_floor_id, p_variant, p_embedded_sha256, p_overlay_sha256, p_actor,
    p_visual_result, p_corner_alignment, p_decision, p_rationale, p_evidence_ref
  )
  RETURNING id INTO v_review_id;
  PERFORM quasar.record_mutation(
    p_actor, 'map', 'floor_asset_review', v_review_id::text, 'review_recorded',
    jsonb_build_object('floorId', p_floor_id, 'variant', p_variant, 'decision', p_decision)
  );
  RETURN v_review_id;
END $$;
ALTER FUNCTION quasar.record_floor_asset_review(text, text, text, char, char, text, text, text, text, text) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.record_floor_asset_review(text, text, text, char, char, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.record_floor_asset_review(text, text, text, char, char, text, text, text, text, text) TO quasar_app;

-- 5. Explicit least-privilege read grants for `quasar_app`.
--    NEVER grant table-level SELECT on `quasar.admin_users` (protects `password_hash`).
REVOKE ALL ON TABLE
  quasar.admin_users, quasar.admin_sessions, quasar.data_revisions,
  quasar.audit_logs, quasar.outbox_state, quasar.outbox_events,
  quasar.floor_asset_reviews, quasar.floor_asset_selections
FROM PUBLIC, quasar_app, quasar_importer;

GRANT SELECT (id, email, display_name, role, is_active, failed_login_count, locked_until, last_login_at, version, created_at, updated_at)
  ON TABLE quasar.admin_users TO quasar_app;
GRANT SELECT ON TABLE
  quasar.admin_sessions, quasar.data_revisions, quasar.audit_logs,
  quasar.outbox_state, quasar.outbox_events,
  quasar.floor_asset_reviews, quasar.floor_asset_selections
TO quasar_app;
