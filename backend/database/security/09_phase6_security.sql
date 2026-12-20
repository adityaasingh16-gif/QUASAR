-- QUASAR 5.0 — Phase 6 Security Procedures & Seed Data: 09_phase6_security.sql
-- Owner: quasar_owner (NOLOGIN) | Fixed search_path = pg_catalog, quasar, pg_temp

CREATE OR REPLACE FUNCTION quasar.upsert_qr_identity(
  p_actor text,
  p_id text,
  p_code text,
  p_label text,
  p_target_type text,
  p_room_id text,
  p_entrance_node_id text,
  p_event_venue_id text,
  p_custom_path text
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_role text;
  v_event_id text;
BEGIN
  SELECT u.role INTO v_role FROM quasar.admin_users u WHERE u.id = p_actor AND u.is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_target_type = 'event_venue' THEN
    SELECT event_id INTO v_event_id FROM quasar.event_venues WHERE id = p_event_venue_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'missing event_venue'; END IF;
    PERFORM quasar.assert_event_manager(p_actor, v_event_id);
  ELSIF v_role NOT IN ('super_admin', 'campus_editor') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  INSERT INTO quasar.qr_identities(
    id, code, label, target_type, room_id, entrance_node_id, event_venue_id, custom_path
  ) VALUES (
    p_id, upper(btrim(p_code)), btrim(p_label), p_target_type, p_room_id, p_entrance_node_id, p_event_venue_id, p_custom_path
  )
  ON CONFLICT (code) DO UPDATE SET
    label = EXCLUDED.label,
    target_type = EXCLUDED.target_type,
    room_id = EXCLUDED.room_id,
    entrance_node_id = EXCLUDED.entrance_node_id,
    event_venue_id = EXCLUDED.event_venue_id,
    custom_path = EXCLUDED.custom_path,
    is_active = true;

  PERFORM quasar.record_mutation(
    p_actor, 'directory', 'qr_identity', p_id, 'upserted',
    jsonb_build_object('code', upper(btrim(p_code)), 'targetType', p_target_type)
  );
  RETURN p_id;
END $$;
ALTER FUNCTION quasar.upsert_qr_identity(text, text, text, text, text, text, text, text, text) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.upsert_qr_identity(text, text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.upsert_qr_identity(text, text, text, text, text, text, text, text, text) TO quasar_app;

-- Least-privilege read grants for `quasar_app`.
REVOKE ALL ON TABLE quasar.room_aliases, quasar.qr_identities, quasar.visitor_profiles
  FROM PUBLIC, quasar_app, quasar_importer;
GRANT SELECT ON TABLE quasar.room_aliases, quasar.qr_identities, quasar.visitor_profiles
  TO quasar_app;

-- Idempotent baseline seed: Visitor Profiles
INSERT INTO quasar.visitor_profiles(id, slug, title, subtitle, recommended_entry_node_id, accessible_default, checklist_json, highlights_json, sort_order)
VALUES
  ('vp-fresher', 'fresher', 'Fresher & Orientation', 'First-week campus orientation across ground-floor admin, labs, and library.', 'ent@0', false,
   '["Locate 012 Administration for document verification","Find 001 Workshop & Ground Labs","Bookmark Lift L1 & L2 cores for upper floors","Save QR code for Main Entrance"]'::jsonb,
   '["F0-012","F0-001"]'::jsonb, 1),
  ('vp-visitor', 'visitor', 'Visitor & Parent', 'Guided arrival from Main Entrance to admissions, principal office, and seminar halls.', 'ent@0', false,
   '["Check in at Ground Floor Reception / 012 Administration","Use floor-by-floor directory for faculty cabins","Check live announcements before heading to auditorium"]'::jsonb,
   '["F0-012"]'::jsonb, 2),
  ('vp-accessible', 'accessible', 'Step-Free & Accessible', 'Step-free routing prioritizing ramp entrance and verified lift corridors.', 'rmp@0', true,
   '["Enter via Ramp Entrance (rmp@0)","Use Step-Free mode in Route Planner","Avoid stair cores S1-S3"]'::jsonb,
   '["F0-012"]'::jsonb, 3),
  ('vp-event', 'event-attendee', 'Event & Fest Attendee', 'Fast access to event registration desks, active stalls, and temporary closures.', 'ent@0', false,
   '["Scan event venue QR code at entrance","Check active campus announcements","Follow live event route overlays"]'::jsonb,
   '[]'::jsonb, 4)
ON CONFLICT (id) DO NOTHING;

-- Idempotent baseline seed: Entrance & Room QR identities (only if referenced node/rooms exist)
INSERT INTO quasar.qr_identities(id, code, label, target_type, entrance_node_id)
SELECT 'qr-main-entrance', 'MAIN-ENTRANCE', 'Main Campus Entrance', 'entrance', n.id
FROM quasar.nav_nodes n
WHERE n.id = 'ent@0' AND n.kind = 'entrance'
ON CONFLICT (id) DO NOTHING;

INSERT INTO quasar.qr_identities(id, code, label, target_type, room_id)
SELECT 'qr-room-' || r.id, 'ROOM-' || upper(regexp_replace(r.id, '[^a-zA-Z0-9-]', '-', 'g')), r.room_no || ' · ' || r.name, 'room', r.id
FROM quasar.rooms r
ON CONFLICT (id) DO NOTHING;
