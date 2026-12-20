-- QUASAR 5.0 — Phase 7 Security Procedures & Grants: 10_phase7_security.sql
-- Owner: quasar_owner (NOLOGIN) | Fixed search_path = pg_catalog, quasar, pg_temp

CREATE OR REPLACE FUNCTION quasar.record_research_observation(
  p_participant_type text,
  p_scenario text,
  p_outcome text,
  p_duration_seconds integer,
  p_notes text,
  p_floor_level integer
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO quasar.research_observations(participant_type, scenario, outcome, duration_seconds, notes, floor_level)
  VALUES (btrim(p_participant_type), btrim(p_scenario), p_outcome, p_duration_seconds, btrim(p_notes), p_floor_level)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
ALTER FUNCTION quasar.record_research_observation(text, text, text, integer, text, integer) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.record_research_observation(text, text, text, integer, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.record_research_observation(text, text, text, integer, text, integer) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.record_usability_test_session(
  p_persona_slug text,
  p_task_name text,
  p_success boolean,
  p_sus_score integer,
  p_feedback text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO quasar.usability_test_sessions(persona_slug, task_name, success, sus_score, feedback)
  VALUES (btrim(p_persona_slug), btrim(p_task_name), p_success, p_sus_score, p_feedback)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
ALTER FUNCTION quasar.record_usability_test_session(text, text, boolean, integer, text) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.record_usability_test_session(text, text, boolean, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.record_usability_test_session(text, text, boolean, integer, text) TO quasar_app;

CREATE OR REPLACE FUNCTION quasar.record_analytics_event(
  p_event_name text,
  p_floor_level integer,
  p_target_type text,
  p_accessible boolean
)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, quasar, pg_temp
AS $$
DECLARE
  v_id bigint;
BEGIN
  INSERT INTO quasar.analytics_events(event_name, floor_level, target_type, accessible)
  VALUES (p_event_name, p_floor_level, p_target_type, p_accessible)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
ALTER FUNCTION quasar.record_analytics_event(text, integer, text, boolean) OWNER TO quasar_owner;
REVOKE ALL ON FUNCTION quasar.record_analytics_event(text, integer, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar.record_analytics_event(text, integer, text, boolean) TO quasar_app;

-- Least-privilege read grants for `quasar_app` (NO direct INSERT/UPDATE/DELETE).
REVOKE ALL ON TABLE quasar.research_observations, quasar.usability_test_sessions, quasar.analytics_events
  FROM PUBLIC, quasar_app, quasar_importer;
GRANT SELECT ON TABLE quasar.research_observations, quasar.usability_test_sessions, quasar.analytics_events
  TO quasar_app;
