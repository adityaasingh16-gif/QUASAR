-- QUASAR 5.0 — Phase 5 Security Procedures & Grants: 08_phase5_security.sql
-- Owner: quasar_owner (NOLOGIN) | Fixed search_path = pg_catalog, quasar, pg_temp
-- Preserves least-privilege boundary: quasar_app has SELECT only on Phase 5 tables
-- and executes mutations solely through SECURITY DEFINER procedures.

-- 1. Event-manager ownership & delegation guard (callable internally or by owner procedures).
CREATE OR REPLACE FUNCTION quasar.assert_event_manager(p_actor text, p_event_id text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_role text;
BEGIN
  SELECT u.role INTO v_role
  FROM quasar.admin_users u
  WHERE u.id = p_actor AND u.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_role IN ('super_admin', 'campus_editor') THEN
    RETURN;
  END IF;

  IF v_role = 'event_manager' AND EXISTS (
    SELECT 1 FROM quasar.events e
    WHERE e.id = p_event_id AND (
      e.owner_admin_id = p_actor
      OR EXISTS (
        SELECT 1 FROM quasar.event_manager_assignments a
        WHERE a.event_id = e.id AND a.manager_admin_id = p_actor AND a.active
      )
    )
  ) THEN
    RETURN;
  END IF;

  RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
END $$;
ALTER FUNCTION quasar.assert_event_manager(text, text) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.assert_event_manager(text, text) FROM PUBLIC, quasar_app;

-- 2. Event lifecycle & delegation procedures.
CREATE OR REPLACE FUNCTION quasar.create_event(
  p_actor text,
  p_id text,
  p_title text,
  p_description text,
  p_owner_admin_id text,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_role text;
  v_owner text;
  v_status text;
BEGIN
  SELECT u.role INTO v_role FROM quasar.admin_users u WHERE u.id = p_actor AND u.is_active;
  IF NOT FOUND OR v_role NOT IN ('super_admin', 'campus_editor', 'event_manager') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'invalid event window';
  END IF;

  v_owner := COALESCE(NULLIF(btrim(p_owner_admin_id), ''), p_actor);
  IF v_role = 'event_manager' AND v_owner <> p_actor THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM quasar.admin_users WHERE id = v_owner AND is_active) THEN
    RAISE EXCEPTION 'invalid owner_admin_id';
  END IF;

  v_status := CASE
    WHEN now() >= p_ends_at THEN 'expired'
    WHEN now() >= p_starts_at THEN 'active'
    ELSE 'scheduled'
  END;

  INSERT INTO quasar.events(id, title, description, created_by, owner_admin_id, status, starts_at, ends_at)
  VALUES (p_id, btrim(p_title), p_description, p_actor, v_owner, v_status, p_starts_at, p_ends_at);

  PERFORM quasar.record_mutation(
    p_actor, 'events', 'event', p_id, 'created',
    jsonb_build_object('status', v_status, 'ownerAdminId', v_owner, 'startsAt', p_starts_at, 'endsAt', p_ends_at)
  );
  RETURN p_id;
END $$;
ALTER FUNCTION quasar.create_event(text, text, text, text, text, timestamptz, timestamptz) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.create_event(text, text, text, text, text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.create_event(text, text, text, text, text, timestamptz, timestamptz) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.update_event_status(
  p_actor text,
  p_event_id text,
  p_expected_version integer,
  p_status text
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_version integer;
BEGIN
  IF p_status NOT IN ('scheduled','active','expired','cancelled') THEN
    RAISE EXCEPTION 'invalid event status';
  END IF;
  PERFORM quasar.assert_event_manager(p_actor, p_event_id);

  UPDATE quasar.events
  SET status = p_status, version = version + 1, updated_at = now()
  WHERE id = p_event_id AND version = p_expected_version
  RETURNING version INTO v_version;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'missing event or stale version' USING ERRCODE = '40001';
  END IF;

  PERFORM quasar.record_mutation(
    p_actor, 'events', 'event', p_event_id, 'status_changed',
    jsonb_build_object('status', p_status, 'version', v_version)
  );
  RETURN v_version;
END $$;
ALTER FUNCTION quasar.update_event_status(text, text, integer, text) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.update_event_status(text, text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.update_event_status(text, text, integer, text) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.assign_event_manager(
  p_actor text,
  p_event_id text,
  p_manager_admin_id text,
  p_active boolean
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_role text;
  v_owner text;
BEGIN
  SELECT u.role INTO v_role FROM quasar.admin_users u WHERE u.id = p_actor AND u.is_active;
  SELECT e.owner_admin_id INTO v_owner FROM quasar.events e WHERE e.id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'missing event' USING ERRCODE = '40001';
  END IF;
  IF v_role NOT IN ('super_admin','campus_editor') AND p_actor <> v_owner THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM quasar.admin_users WHERE id = p_manager_admin_id AND is_active) THEN
    RAISE EXCEPTION 'invalid manager_admin_id';
  END IF;

  INSERT INTO quasar.event_manager_assignments(event_id, manager_admin_id, assigned_by, active, assigned_at, revoked_at)
  VALUES (p_event_id, p_manager_admin_id, p_actor, p_active, now(), CASE WHEN p_active THEN NULL ELSE now() END)
  ON CONFLICT (event_id, manager_admin_id) DO UPDATE
    SET active = EXCLUDED.active,
        assigned_by = EXCLUDED.assigned_by,
        assigned_at = CASE WHEN EXCLUDED.active THEN now() ELSE event_manager_assignments.assigned_at END,
        revoked_at = CASE WHEN EXCLUDED.active THEN NULL ELSE now() END;

  PERFORM quasar.record_mutation(
    p_actor, 'events', 'event_manager_assignment', p_event_id || ':' || p_manager_admin_id,
    CASE WHEN p_active THEN 'manager_assigned' ELSE 'manager_revoked' END,
    jsonb_build_object('eventId', p_event_id, 'managerAdminId', p_manager_admin_id, 'active', p_active)
  );
END $$;
ALTER FUNCTION quasar.assign_event_manager(text, text, text, boolean) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.assign_event_manager(text, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.assign_event_manager(text, text, text, boolean) TO quasar_app;

-- 3. Event venue & event-graph procedures (respecting deferred venue<->node reciprocity).
CREATE OR REPLACE FUNCTION quasar.upsert_event_venue_with_node(
  p_actor text,
  p_event_id text,
  p_venue_id text,
  p_building_id text,
  p_floor_id text,
  p_floor_level integer,
  p_name text,
  p_category text,
  p_description text,
  p_room_id text,
  p_node_id text,
  p_x float8,
  p_z float8
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
BEGIN
  PERFORM quasar.assert_event_manager(p_actor, p_event_id);

  IF (p_room_id IS NOT NULL) = (p_node_id IS NOT NULL) THEN
    RAISE EXCEPTION 'exactly one of room_id or node_id must be provided';
  END IF;

  IF p_room_id IS NOT NULL THEN
    INSERT INTO quasar.event_venues(id, event_id, building_id, floor_id, floor_level, name, category, description, room_id, event_node_id)
    VALUES (p_venue_id, p_event_id, p_building_id, p_floor_id, p_floor_level, btrim(p_name), COALESCE(NULLIF(btrim(p_category), ''), 'stall'), p_description, p_room_id, NULL);
  ELSE
    IF p_x IS NULL OR p_z IS NULL THEN
      RAISE EXCEPTION 'x and z coordinates required for event node';
    END IF;
    INSERT INTO quasar.event_venues(id, event_id, building_id, floor_id, floor_level, name, category, description, room_id, event_node_id)
    VALUES (p_venue_id, p_event_id, p_building_id, p_floor_id, p_floor_level, btrim(p_name), COALESCE(NULLIF(btrim(p_category), ''), 'stall'), p_description, NULL, p_node_id);

    INSERT INTO quasar.event_nav_nodes(id, event_id, building_id, floor_id, floor_level, kind, venue_id, x, z)
    VALUES (p_node_id, p_event_id, p_building_id, p_floor_id, p_floor_level, 'event_venue', p_venue_id, p_x, p_z);
  END IF;

  PERFORM quasar.record_mutation(
    p_actor, 'events', 'event_venue', p_venue_id, 'created',
    jsonb_build_object('eventId', p_event_id, 'floorLevel', p_floor_level, 'roomId', p_room_id, 'eventNodeId', p_node_id)
  );
  RETURN p_venue_id;
END $$;
ALTER FUNCTION quasar.upsert_event_venue_with_node(text, text, text, text, text, integer, text, text, text, text, text, float8, float8) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.upsert_event_venue_with_node(text, text, text, text, text, integer, text, text, text, text, text, float8, float8) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.upsert_event_venue_with_node(text, text, text, text, text, integer, text, text, text, text, text, float8, float8) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.create_event_edge(
  p_actor text,
  p_event_id text,
  p_edge_id text,
  p_a_kind text,
  p_a_id text,
  p_b_kind text,
  p_b_id text,
  p_distance_m float8,
  p_via_json jsonb
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_ab text; v_af text; v_al integer;
  v_bb text; v_bf text; v_bl integer;
BEGIN
  PERFORM quasar.assert_event_manager(p_actor, p_event_id);

  IF p_a_kind = 'permanent' THEN
    SELECT building_id, floor_id, floor_level INTO v_ab, v_af, v_al FROM quasar.nav_nodes WHERE id = p_a_id;
  ELSE
    SELECT building_id, floor_id, floor_level INTO v_ab, v_af, v_al FROM quasar.event_nav_nodes WHERE event_id = p_event_id AND id = p_a_id;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'missing endpoint A'; END IF;

  IF p_b_kind = 'permanent' THEN
    SELECT building_id, floor_id, floor_level INTO v_bb, v_bf, v_bl FROM quasar.nav_nodes WHERE id = p_b_id;
  ELSE
    SELECT building_id, floor_id, floor_level INTO v_bb, v_bf, v_bl FROM quasar.event_nav_nodes WHERE event_id = p_event_id AND id = p_b_id;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'missing endpoint B'; END IF;

  INSERT INTO quasar.event_nav_edges(
    id, event_id,
    a_kind, a_perm_id, a_event_id, a_building_id, a_floor_id, a_floor_level,
    b_kind, b_perm_id, b_event_id, b_building_id, b_floor_id, b_floor_level,
    distance_m, via_json
  ) VALUES (
    p_edge_id, p_event_id,
    p_a_kind, CASE WHEN p_a_kind = 'permanent' THEN p_a_id ELSE NULL END, CASE WHEN p_a_kind = 'event' THEN p_a_id ELSE NULL END, v_ab, v_af, v_al,
    p_b_kind, CASE WHEN p_b_kind = 'permanent' THEN p_b_id ELSE NULL END, CASE WHEN p_b_kind = 'event' THEN p_b_id ELSE NULL END, v_bb, v_bf, v_bl,
    p_distance_m, p_via_json
  );

  PERFORM quasar.record_mutation(
    p_actor, 'events', 'event_nav_edge', p_edge_id, 'created',
    jsonb_build_object('eventId', p_event_id, 'distanceM', p_distance_m)
  );
  RETURN p_edge_id;
END $$;
ALTER FUNCTION quasar.create_event_edge(text, text, text, text, text, text, text, float8, jsonb) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.create_event_edge(text, text, text, text, text, text, text, float8, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.create_event_edge(text, text, text, text, text, text, text, float8, jsonb) TO quasar_app;

-- 4. Temporary condition procedures (typed targets + RBAC + atomic outbox).
CREATE OR REPLACE FUNCTION quasar.create_temporary_condition(
  p_actor text,
  p_id text,
  p_event_id text,
  p_condition_type text,
  p_room_id text,
  p_edge_id text,
  p_node_id text,
  p_core_id text,
  p_event_node_id text,
  p_event_edge_id text,
  p_title text,
  p_reason text,
  p_effective_start timestamptz,
  p_effective_end timestamptz
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_role text;
  v_node_kind text;
  v_core_kind text;
  v_status text;
BEGIN
  IF p_event_id IS NOT NULL THEN
    PERFORM quasar.assert_event_manager(p_actor, p_event_id);
  ELSE
    SELECT u.role INTO v_role FROM quasar.admin_users u WHERE u.id = p_actor AND u.is_active;
    IF NOT FOUND OR v_role NOT IN ('super_admin', 'campus_editor', 'facilities_ops') THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_node_id IS NOT NULL THEN
    SELECT kind INTO v_node_kind FROM quasar.nav_nodes WHERE id = p_node_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'missing nav_node'; END IF;
  END IF;
  IF p_core_id IS NOT NULL THEN
    SELECT kind INTO v_core_kind FROM quasar.vertical_cores WHERE id = p_core_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'missing vertical_core'; END IF;
  END IF;

  v_status := CASE
    WHEN now() >= p_effective_end THEN 'expired'
    WHEN now() >= p_effective_start THEN 'active'
    ELSE 'scheduled'
  END;

  INSERT INTO quasar.temporary_conditions(
    id, event_id, condition_type, room_id, edge_id, node_id, node_kind,
    core_id, core_kind, event_node_id, event_edge_id,
    title, reason, status, effective_start, effective_end, created_by
  ) VALUES (
    p_id, p_event_id, p_condition_type, p_room_id, p_edge_id, p_node_id, v_node_kind,
    p_core_id, v_core_kind, p_event_node_id, p_event_edge_id,
    btrim(p_title), p_reason, v_status, p_effective_start, p_effective_end, p_actor
  );

  PERFORM quasar.record_mutation(
    p_actor, 'conditions', 'temporary_condition', p_id, 'created',
    jsonb_build_object('conditionType', p_condition_type, 'status', v_status, 'eventId', p_event_id)
  );
  RETURN p_id;
END $$;
ALTER FUNCTION quasar.create_temporary_condition(text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, timestamptz) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.create_temporary_condition(text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.create_temporary_condition(text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, timestamptz) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.cancel_temporary_condition(
  p_actor text,
  p_id text,
  p_expected_version integer
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_event_id text;
  v_role text;
  v_version integer;
BEGIN
  SELECT event_id INTO v_event_id FROM quasar.temporary_conditions WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'missing condition' USING ERRCODE = '40001';
  END IF;

  IF v_event_id IS NOT NULL THEN
    PERFORM quasar.assert_event_manager(p_actor, v_event_id);
  ELSE
    SELECT u.role INTO v_role FROM quasar.admin_users u WHERE u.id = p_actor AND u.is_active;
    IF NOT FOUND OR v_role NOT IN ('super_admin', 'campus_editor', 'facilities_ops') THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE quasar.temporary_conditions
  SET status = 'cancelled', version = version + 1, updated_at = now()
  WHERE id = p_id AND version = p_expected_version AND status IN ('scheduled', 'active')
  RETURNING version INTO v_version;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'stale version or terminal condition' USING ERRCODE = '40001';
  END IF;

  PERFORM quasar.record_mutation(
    p_actor, 'conditions', 'temporary_condition', p_id, 'cancelled',
    jsonb_build_object('version', v_version)
  );
  RETURN v_version;
END $$;
ALTER FUNCTION quasar.cancel_temporary_condition(text, text, integer) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.cancel_temporary_condition(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.cancel_temporary_condition(text, text, integer) TO quasar_app;

-- 5. Announcement procedures.
CREATE OR REPLACE FUNCTION quasar.create_announcement(
  p_actor text,
  p_id text,
  p_title text,
  p_body text,
  p_severity text,
  p_floor_level integer,
  p_event_id text,
  p_effective_start timestamptz,
  p_effective_end timestamptz
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_role text;
  v_status text;
BEGIN
  IF p_event_id IS NOT NULL THEN
    PERFORM quasar.assert_event_manager(p_actor, p_event_id);
  ELSE
    SELECT u.role INTO v_role FROM quasar.admin_users u WHERE u.id = p_actor AND u.is_active;
    IF NOT FOUND OR v_role NOT IN ('super_admin', 'campus_editor', 'facilities_ops') THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_status := CASE
    WHEN now() >= p_effective_end THEN 'expired'
    WHEN now() >= p_effective_start THEN 'active'
    ELSE 'scheduled'
  END;

  INSERT INTO quasar.announcements(
    id, title, body, severity, floor_level, event_id, status, effective_start, effective_end, created_by
  ) VALUES (
    p_id, btrim(p_title), btrim(p_body), p_severity, p_floor_level, p_event_id, v_status, p_effective_start, p_effective_end, p_actor
  );

  PERFORM quasar.record_mutation(
    p_actor, 'announcements', 'announcement', p_id, 'created',
    jsonb_build_object('severity', p_severity, 'status', v_status, 'floorLevel', p_floor_level)
  );
  RETURN p_id;
END $$;
ALTER FUNCTION quasar.create_announcement(text, text, text, text, text, integer, text, timestamptz, timestamptz) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.create_announcement(text, text, text, text, text, integer, text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.create_announcement(text, text, text, text, text, integer, text, timestamptz, timestamptz) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.cancel_announcement(
  p_actor text,
  p_id text,
  p_expected_version integer
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_event_id text;
  v_role text;
  v_version integer;
BEGIN
  SELECT event_id INTO v_event_id FROM quasar.announcements WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'missing announcement' USING ERRCODE = '40001';
  END IF;
  IF v_event_id IS NOT NULL THEN
    PERFORM quasar.assert_event_manager(p_actor, v_event_id);
  ELSE
    SELECT u.role INTO v_role FROM quasar.admin_users u WHERE u.id = p_actor AND u.is_active;
    IF NOT FOUND OR v_role NOT IN ('super_admin', 'campus_editor', 'facilities_ops') THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE quasar.announcements
  SET status = 'cancelled', version = version + 1, updated_at = now()
  WHERE id = p_id AND version = p_expected_version AND status IN ('scheduled', 'active')
  RETURNING version INTO v_version;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'stale version or terminal announcement' USING ERRCODE = '40001';
  END IF;

  PERFORM quasar.record_mutation(
    p_actor, 'announcements', 'announcement', p_id, 'cancelled',
    jsonb_build_object('version', v_version)
  );
  RETURN v_version;
END $$;
ALTER FUNCTION quasar.cancel_announcement(text, text, integer) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.cancel_announcement(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.cancel_announcement(text, text, integer) TO quasar_app;

-- 6. Idempotent FOR UPDATE SKIP LOCKED lifecycle worker tick (scheduled->active->expired).
CREATE OR REPLACE FUNCTION quasar.run_lifecycle_tick(p_batch_limit integer DEFAULT 100)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_batch_limit, 100), 100));
  v_cond_ids text[];
  v_event_ids text[];
  v_ann_ids text[];
  v_rev bigint;
  v_batch jsonb;
  v_total integer := 0;
BEGIN
  -- Temporary conditions transitions
  WITH due AS (
    SELECT id,
           CASE WHEN now() >= effective_end THEN 'expired' ELSE 'active' END AS next_status
    FROM quasar.temporary_conditions
    WHERE (status = 'scheduled' AND now() >= effective_start AND now() < effective_end)
       OR (status IN ('scheduled','active') AND now() >= effective_end)
    ORDER BY effective_start, id
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  ),
  upd AS (
    UPDATE quasar.temporary_conditions tc
    SET status = due.next_status, version = tc.version + 1, updated_at = now()
    FROM due
    WHERE tc.id = due.id
    RETURNING tc.id, tc.status, tc.version
  )
  SELECT array_agg(id),
         jsonb_agg(jsonb_build_object('id', id, 'status', status, 'version', version))
  INTO v_cond_ids, v_batch
  FROM upd;

  IF COALESCE(array_length(v_cond_ids, 1), 0) > 0 THEN
    UPDATE quasar.data_revisions SET revision = revision + 1, updated_at = now()
    WHERE domain = 'conditions' RETURNING revision INTO v_rev;

    SELECT jsonb_agg(jsonb_build_object(
      'domain', 'conditions', 'revision', v_rev,
      'entity_type', 'temporary_condition', 'entity_id', elem->>'id',
      'action', 'lifecycle_' || (elem->>'status'), 'payload', elem
    )) INTO v_batch
    FROM jsonb_array_elements(v_batch) elem;

    PERFORM quasar.append_outbox_batch(v_batch);
    v_total := v_total + array_length(v_cond_ids, 1);
  END IF;

  -- Events transitions
  WITH due AS (
    SELECT id,
           CASE WHEN now() >= ends_at THEN 'expired' ELSE 'active' END AS next_status
    FROM quasar.events
    WHERE (status = 'scheduled' AND now() >= starts_at AND now() < ends_at)
       OR (status IN ('scheduled','active') AND now() >= ends_at)
    ORDER BY starts_at, id
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  ),
  upd AS (
    UPDATE quasar.events e
    SET status = due.next_status, version = e.version + 1, updated_at = now()
    FROM due
    WHERE e.id = due.id
    RETURNING e.id, e.status, e.version
  )
  SELECT array_agg(id),
         jsonb_agg(jsonb_build_object('id', id, 'status', status, 'version', version))
  INTO v_event_ids, v_batch
  FROM upd;

  IF COALESCE(array_length(v_event_ids, 1), 0) > 0 THEN
    UPDATE quasar.data_revisions SET revision = revision + 1, updated_at = now()
    WHERE domain = 'events' RETURNING revision INTO v_rev;

    SELECT jsonb_agg(jsonb_build_object(
      'domain', 'events', 'revision', v_rev,
      'entity_type', 'event', 'entity_id', elem->>'id',
      'action', 'lifecycle_' || (elem->>'status'), 'payload', elem
    )) INTO v_batch
    FROM jsonb_array_elements(v_batch) elem;

    PERFORM quasar.append_outbox_batch(v_batch);
    v_total := v_total + array_length(v_event_ids, 1);
  END IF;

  -- Announcements transitions
  WITH due AS (
    SELECT id,
           CASE WHEN now() >= effective_end THEN 'expired' ELSE 'active' END AS next_status
    FROM quasar.announcements
    WHERE (status = 'scheduled' AND now() >= effective_start AND now() < effective_end)
       OR (status IN ('scheduled','active') AND now() >= effective_end)
    ORDER BY effective_start, id
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  ),
  upd AS (
    UPDATE quasar.announcements a
    SET status = due.next_status, version = a.version + 1, updated_at = now()
    FROM due
    WHERE a.id = due.id
    RETURNING a.id, a.status, a.version
  )
  SELECT array_agg(id),
         jsonb_agg(jsonb_build_object('id', id, 'status', status, 'version', version))
  INTO v_ann_ids, v_batch
  FROM upd;

  IF COALESCE(array_length(v_ann_ids, 1), 0) > 0 THEN
    UPDATE quasar.data_revisions SET revision = revision + 1, updated_at = now()
    WHERE domain = 'announcements' RETURNING revision INTO v_rev;

    SELECT jsonb_agg(jsonb_build_object(
      'domain', 'announcements', 'revision', v_rev,
      'entity_type', 'announcement', 'entity_id', elem->>'id',
      'action', 'lifecycle_' || (elem->>'status'), 'payload', elem
    )) INTO v_batch
    FROM jsonb_array_elements(v_batch) elem;

    PERFORM quasar.append_outbox_batch(v_batch);
    v_total := v_total + array_length(v_ann_ids, 1);
  END IF;

  RETURN v_total;
END $$;
ALTER FUNCTION quasar.run_lifecycle_tick(integer) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.run_lifecycle_tick(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.run_lifecycle_tick(integer) TO quasar_app;

-- 7. Explicit least-privilege read grants for `quasar_app`.
REVOKE ALL ON TABLE
  quasar.events, quasar.event_manager_assignments, quasar.event_venues,
  quasar.event_nav_nodes, quasar.event_nav_edges,
  quasar.temporary_conditions, quasar.announcements
FROM PUBLIC, quasar_app, quasar_importer;

GRANT SELECT ON TABLE
  quasar.events, quasar.event_manager_assignments, quasar.event_venues,
  quasar.event_nav_nodes, quasar.event_nav_edges,
  quasar.temporary_conditions, quasar.announcements
TO quasar_app;
