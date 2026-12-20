-- QUASAR Phase 0.4 disposable PostgreSQL 16 schema contract.
-- Execute only in a fresh isolated validation database as a cluster administrator.
-- This creates roles/schema only; it does not create a database or drop objects.
-- NOT a production migration. Stop on first SQL error.

CREATE ROLE quasar_q04_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE quasar_q04_outbox_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE quasar_q04_mutation_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE quasar_q04_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE quasar_q04_app_login NOLOGIN INHERIT IN ROLE quasar_q04_app;
CREATE SCHEMA quasar_q04 AUTHORIZATION quasar_q04_owner;
REVOKE ALL ON SCHEMA quasar_q04 FROM PUBLIC;
GRANT USAGE ON SCHEMA quasar_q04 TO quasar_q04_app, quasar_q04_outbox_owner, quasar_q04_mutation_owner;
GRANT CREATE ON SCHEMA quasar_q04 TO quasar_q04_outbox_owner, quasar_q04_mutation_owner;

CREATE FUNCTION quasar_q04.quasar_is_finite_float8(p double precision)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog
AS $$ SELECT $1 > '-Infinity'::float8 AND $1 < 'Infinity'::float8 $$;
ALTER FUNCTION quasar_q04.quasar_is_finite_float8(float8) OWNER TO quasar_q04_owner;
REVOKE ALL ON FUNCTION quasar_q04.quasar_is_finite_float8(float8) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar_q04.quasar_is_finite_float8(float8) TO quasar_q04_owner, quasar_q04_mutation_owner;

CREATE TABLE quasar_q04.admin_users(
 id text PRIMARY KEY, role text NOT NULL CHECK(role IN ('super_admin','campus_editor','event_manager','facilities_ops','viewer')),
 is_active boolean NOT NULL DEFAULT true);
CREATE TABLE quasar_q04.buildings(id text PRIMARY KEY, name text NOT NULL);
CREATE TABLE quasar_q04.floors(
 id text PRIMARY KEY, building_id text NOT NULL REFERENCES quasar_q04.buildings(id) ON DELETE RESTRICT,
 level integer NOT NULL, UNIQUE(building_id,level), UNIQUE(id,building_id,level));
CREATE TABLE quasar_q04.rooms(
 id text PRIMARY KEY, building_id text NOT NULL, floor_id text NOT NULL, floor_level integer NOT NULL,
 name text NOT NULL, availability text NOT NULL DEFAULT 'open' CHECK(availability IN ('open','restricted','closed','maintenance')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(floor_id,building_id,floor_level) REFERENCES quasar_q04.floors(id,building_id,level) ON DELETE RESTRICT,
 UNIQUE(id,building_id,floor_id,floor_level));
CREATE TABLE quasar_q04.vertical_cores(
 id text PRIMARY KEY, building_id text NOT NULL REFERENCES quasar_q04.buildings(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('stair','external_stair','lift')), UNIQUE(id,kind), UNIQUE(id,building_id), UNIQUE(id,building_id,kind));
CREATE TABLE quasar_q04.vertical_core_landings(
 core_id text NOT NULL, building_id text NOT NULL, floor_id text NOT NULL, floor_level integer NOT NULL,
 PRIMARY KEY(core_id,floor_id), UNIQUE(core_id,building_id,floor_id,floor_level),
 FOREIGN KEY(core_id,building_id) REFERENCES quasar_q04.vertical_cores(id,building_id) ON DELETE CASCADE,
 FOREIGN KEY(floor_id,building_id,floor_level) REFERENCES quasar_q04.floors(id,building_id,level) ON DELETE RESTRICT);
CREATE TABLE quasar_q04.nav_nodes(
 id text PRIMARY KEY, building_id text NOT NULL, floor_id text NOT NULL, floor_level integer NOT NULL,
 kind text NOT NULL CHECK(kind IN ('corridor','destination','entrance','ramp-entrance','stair','lift')),
 room_id text NULL, core_id text NULL, core_kind text NULL,
 x float8 NOT NULL CHECK(quasar_q04.quasar_is_finite_float8(x)), z float8 NOT NULL CHECK(quasar_q04.quasar_is_finite_float8(z)),
 CHECK((kind='destination')=(room_id IS NOT NULL)),
 CHECK((kind='lift' AND core_id IS NOT NULL AND core_kind='lift') OR (kind='stair' AND core_id IS NOT NULL AND core_kind IN('stair','external_stair'))
    OR (kind NOT IN ('stair','lift') AND core_id IS NULL AND core_kind IS NULL)),
 FOREIGN KEY(floor_id,building_id,floor_level) REFERENCES quasar_q04.floors(id,building_id,level) ON DELETE RESTRICT,
 FOREIGN KEY(room_id,building_id,floor_id,floor_level) REFERENCES quasar_q04.rooms(id,building_id,floor_id,floor_level) ON DELETE RESTRICT,
 FOREIGN KEY(core_id,building_id,core_kind) REFERENCES quasar_q04.vertical_cores(id,building_id,kind) ON DELETE RESTRICT,
 FOREIGN KEY(core_id,building_id,floor_id,floor_level) REFERENCES quasar_q04.vertical_core_landings(core_id,building_id,floor_id,floor_level) ON DELETE RESTRICT,
 UNIQUE(id,kind), UNIQUE(id,building_id,floor_id,floor_level), UNIQUE(id,building_id,floor_id,floor_level,core_id,core_kind));
CREATE TABLE quasar_q04.nav_edges(
 id text PRIMARY KEY, building_id text NOT NULL, node_a text NOT NULL, floor_a text NOT NULL, level_a int NOT NULL,
 node_b text NOT NULL, floor_b text NOT NULL, level_b int NOT NULL, kind text NOT NULL CHECK(kind IN('corridor','door','stair','lift')),
 core_id text NULL, core_kind text NULL, distance_m float8 NOT NULL CHECK(quasar_q04.quasar_is_finite_float8(distance_m) AND distance_m>=0),
 via_json jsonb NULL CHECK(via_json IS NULL OR jsonb_typeof(via_json)='array'),
 CHECK(node_a<>node_b),
 CHECK((kind IN('corridor','door') AND floor_a=floor_b AND level_a=level_b AND core_id IS NULL AND core_kind IS NULL)
    OR (kind='lift' AND floor_a<>floor_b AND abs(level_a-level_b)=1 AND core_id IS NOT NULL AND core_kind='lift')
    OR (kind='stair' AND floor_a<>floor_b AND abs(level_a-level_b)=1 AND core_id IS NOT NULL AND core_kind IN('stair','external_stair'))),
 FOREIGN KEY(node_a,building_id,floor_a,level_a) REFERENCES quasar_q04.nav_nodes(id,building_id,floor_id,floor_level) ON DELETE RESTRICT,
 FOREIGN KEY(node_b,building_id,floor_b,level_b) REFERENCES quasar_q04.nav_nodes(id,building_id,floor_id,floor_level) ON DELETE RESTRICT,
 FOREIGN KEY(core_id,building_id,core_kind) REFERENCES quasar_q04.vertical_cores(id,building_id,kind) ON DELETE RESTRICT);
CREATE UNIQUE INDEX nav_edges_undirected_uq ON quasar_q04.nav_edges
 ((LEAST(node_a,node_b)),(GREATEST(node_a,node_b)),kind);

CREATE TABLE quasar_q04.events(
 id text PRIMARY KEY, title text NOT NULL, created_by text NOT NULL REFERENCES quasar_q04.admin_users(id) ON DELETE RESTRICT,
 owner_admin_id text NOT NULL REFERENCES quasar_q04.admin_users(id) ON DELETE RESTRICT,
 status text NOT NULL CHECK(status IN('scheduled','active','expired','cancelled')),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at), version int NOT NULL DEFAULT 1 CHECK(version>0), UNIQUE(id));
CREATE TABLE quasar_q04.event_manager_assignments(
 event_id text NOT NULL REFERENCES quasar_q04.events(id) ON DELETE CASCADE,
 manager_admin_id text NOT NULL REFERENCES quasar_q04.admin_users(id) ON DELETE RESTRICT,
 assigned_by text NOT NULL REFERENCES quasar_q04.admin_users(id) ON DELETE RESTRICT,
 active boolean NOT NULL DEFAULT true, assigned_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz NULL,
 PRIMARY KEY(event_id,manager_admin_id), CHECK((active AND revoked_at IS NULL) OR (NOT active AND revoked_at IS NOT NULL)));
CREATE TABLE quasar_q04.event_venues(
 id text PRIMARY KEY, event_id text NOT NULL REFERENCES quasar_q04.events(id) ON DELETE CASCADE,
 building_id text NOT NULL, floor_id text NOT NULL, floor_level int NOT NULL, name text NOT NULL,
 room_id text NULL, event_node_id text NULL, CHECK((room_id IS NOT NULL)<>(event_node_id IS NOT NULL)),
 FOREIGN KEY(floor_id,building_id,floor_level) REFERENCES quasar_q04.floors(id,building_id,level) ON DELETE RESTRICT,
 FOREIGN KEY(room_id,building_id,floor_id,floor_level) REFERENCES quasar_q04.rooms(id,building_id,floor_id,floor_level) ON DELETE RESTRICT,
 UNIQUE(event_id,id), UNIQUE(event_id,event_node_id));
CREATE TABLE quasar_q04.event_nav_nodes(
 id text PRIMARY KEY,event_id text NOT NULL REFERENCES quasar_q04.events(id) ON DELETE CASCADE,
 building_id text NOT NULL,floor_id text NOT NULL,floor_level int NOT NULL,
 kind text NOT NULL CHECK(kind IN('event_venue','event_junction')),venue_id text NULL,
 x float8 NOT NULL CHECK(quasar_q04.quasar_is_finite_float8(x)),z float8 NOT NULL CHECK(quasar_q04.quasar_is_finite_float8(z)),
 CHECK((kind='event_venue' AND venue_id IS NOT NULL) OR (kind='event_junction' AND venue_id IS NULL)),
 FOREIGN KEY(floor_id,building_id,floor_level) REFERENCES quasar_q04.floors(id,building_id,level) ON DELETE RESTRICT,
 FOREIGN KEY(event_id,venue_id) REFERENCES quasar_q04.event_venues(event_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
 UNIQUE(event_id,id),UNIQUE(event_id,id,building_id,floor_id,floor_level),UNIQUE(event_id,venue_id));
ALTER TABLE quasar_q04.event_venues ADD CONSTRAINT event_venue_node_fk
 FOREIGN KEY(event_id,event_node_id,building_id,floor_id,floor_level)
 REFERENCES quasar_q04.event_nav_nodes(event_id,id,building_id,floor_id,floor_level)
 ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE quasar_q04.event_nav_edges(
 id text PRIMARY KEY,event_id text NOT NULL REFERENCES quasar_q04.events(id) ON DELETE CASCADE,
 a_kind text NOT NULL CHECK(a_kind IN('permanent','event')),a_perm_id text NULL,a_event_id text NULL,
 a_building_id text NOT NULL,a_floor_id text NOT NULL,a_floor_level int NOT NULL,
 b_kind text NOT NULL CHECK(b_kind IN('permanent','event')),b_perm_id text NULL,b_event_id text NULL,
 b_building_id text NOT NULL,b_floor_id text NOT NULL,b_floor_level int NOT NULL,
 a_key text GENERATED ALWAYS AS(CASE WHEN a_kind='permanent' THEN 'P:'||a_perm_id ELSE 'E:'||a_event_id END) STORED,
 b_key text GENERATED ALWAYS AS(CASE WHEN b_kind='permanent' THEN 'P:'||b_perm_id ELSE 'E:'||b_event_id END) STORED,
 distance_m float8 NOT NULL CHECK(quasar_q04.quasar_is_finite_float8(distance_m) AND distance_m>=0),
 via_json jsonb NULL CHECK(via_json IS NULL OR jsonb_typeof(via_json)='array'),
 CHECK((a_kind='permanent' AND a_perm_id IS NOT NULL AND a_event_id IS NULL) OR (a_kind='event' AND a_perm_id IS NULL AND a_event_id IS NOT NULL)),
 CHECK((b_kind='permanent' AND b_perm_id IS NOT NULL AND b_event_id IS NULL) OR (b_kind='event' AND b_perm_id IS NULL AND b_event_id IS NOT NULL)),
 CHECK((a_kind='permanent' AND b_kind='event') OR (a_kind='event' AND b_kind='permanent') OR (a_kind='event' AND b_kind='event' AND a_event_id<>b_event_id)),
 CHECK(a_building_id=b_building_id AND a_floor_id=b_floor_id AND a_floor_level=b_floor_level),
 FOREIGN KEY(a_perm_id,a_building_id,a_floor_id,a_floor_level) REFERENCES quasar_q04.nav_nodes(id,building_id,floor_id,floor_level) ON DELETE RESTRICT,
 FOREIGN KEY(b_perm_id,b_building_id,b_floor_id,b_floor_level) REFERENCES quasar_q04.nav_nodes(id,building_id,floor_id,floor_level) ON DELETE RESTRICT,
 FOREIGN KEY(event_id,a_event_id,a_building_id,a_floor_id,a_floor_level) REFERENCES quasar_q04.event_nav_nodes(event_id,id,building_id,floor_id,floor_level) ON DELETE CASCADE,
 FOREIGN KEY(event_id,b_event_id,b_building_id,b_floor_id,b_floor_level) REFERENCES quasar_q04.event_nav_nodes(event_id,id,building_id,floor_id,floor_level) ON DELETE CASCADE,
 UNIQUE(event_id,id));
CREATE UNIQUE INDEX event_edges_undirected_uq ON quasar_q04.event_nav_edges
(event_id,(LEAST(a_key,b_key)),(GREATEST(a_key,b_key)));

CREATE TABLE quasar_q04.temporary_conditions(
 id text PRIMARY KEY,event_id text NULL REFERENCES quasar_q04.events(id) ON DELETE CASCADE,
 condition_type text NOT NULL CHECK(condition_type IN('closure','lift_outage','stair_closure','ramp_closure','diversion')),
 room_id text NULL REFERENCES quasar_q04.rooms(id) ON DELETE RESTRICT, edge_id text NULL REFERENCES quasar_q04.nav_edges(id) ON DELETE RESTRICT,
 node_id text NULL,node_kind text NULL,core_id text NULL,core_kind text NULL,
 event_node_id text NULL,event_edge_id text NULL,title text NOT NULL,
 status text NOT NULL DEFAULT 'scheduled' CHECK(status IN('scheduled','active','expired','cancelled')),
 effective_start timestamptz NOT NULL,effective_end timestamptz NOT NULL CHECK(effective_end>effective_start),
 version int NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(node_id,node_kind) REFERENCES quasar_q04.nav_nodes(id,kind) ON DELETE RESTRICT,
 FOREIGN KEY(core_id,core_kind) REFERENCES quasar_q04.vertical_cores(id,kind) ON DELETE RESTRICT,
 FOREIGN KEY(event_id,event_node_id) REFERENCES quasar_q04.event_nav_nodes(event_id,id) ON DELETE CASCADE,
 FOREIGN KEY(event_id,event_edge_id) REFERENCES quasar_q04.event_nav_edges(event_id,id) ON DELETE CASCADE,
 CHECK((condition_type='lift_outage' AND core_id IS NOT NULL AND core_kind='lift' AND num_nonnulls(room_id,edge_id,node_id,event_node_id,event_edge_id)=0)
 OR (condition_type='stair_closure' AND core_id IS NOT NULL AND core_kind IN('stair','external_stair') AND num_nonnulls(room_id,edge_id,node_id,event_node_id,event_edge_id)=0)
 OR (condition_type='ramp_closure' AND node_id IS NOT NULL AND node_kind='ramp-entrance' AND num_nonnulls(room_id,edge_id,core_id,event_node_id,event_edge_id)=0)
 OR (condition_type IN('closure','diversion') AND num_nonnulls(room_id,edge_id,node_id,event_node_id,event_edge_id)=1 AND core_id IS NULL AND core_kind IS NULL AND ((event_id IS NOT NULL AND num_nonnulls(event_node_id,event_edge_id)=1 AND num_nonnulls(room_id,edge_id,node_id)=0) OR (event_id IS NULL AND event_node_id IS NULL AND event_edge_id IS NULL)))));

CREATE TABLE quasar_q04.qr_identities(
 id text PRIMARY KEY,code text NOT NULL UNIQUE,target_type text NOT NULL CHECK(target_type IN('room','entrance','event_venue','custom')),
 room_id text NULL REFERENCES quasar_q04.rooms(id) ON DELETE RESTRICT,entrance_node_id text NULL,
 entrance_kind text GENERATED ALWAYS AS('entrance'::text) STORED,
 event_venue_id text NULL REFERENCES quasar_q04.event_venues(id) ON DELETE RESTRICT,custom_path text NULL,
 FOREIGN KEY(entrance_node_id,entrance_kind) REFERENCES quasar_q04.nav_nodes(id,kind) MATCH SIMPLE ON DELETE RESTRICT,
 CHECK((target_type='room' AND room_id IS NOT NULL AND entrance_node_id IS NULL AND event_venue_id IS NULL AND custom_path IS NULL)
 OR (target_type='entrance' AND room_id IS NULL AND entrance_node_id IS NOT NULL AND event_venue_id IS NULL AND custom_path IS NULL)
 OR (target_type='event_venue' AND room_id IS NULL AND entrance_node_id IS NULL AND event_venue_id IS NOT NULL AND custom_path IS NULL)
 OR (target_type='custom' AND room_id IS NULL AND entrance_node_id IS NULL AND event_venue_id IS NULL AND custom_path ~ '^/[A-Za-z0-9/_-]{1,120}$')));

CREATE TABLE quasar_q04.data_revisions(domain text PRIMARY KEY,revision bigint NOT NULL CHECK(revision>0));
INSERT INTO quasar_q04.data_revisions VALUES('campus',1),('directory',1),('map',1),('navigation',1),('conditions',1),('events',1),('announcements',1),('identity',1);
CREATE TABLE quasar_q04.audit_logs(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor_admin_id text NOT NULL REFERENCES quasar_q04.admin_users(id) ON DELETE RESTRICT,
 domain text NOT NULL REFERENCES quasar_q04.data_revisions(domain) ON DELETE RESTRICT,entity_type text NOT NULL,entity_id text NOT NULL,
 action text NOT NULL,revision bigint NOT NULL,details jsonb NOT NULL CHECK(jsonb_typeof(details)='object'),created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE quasar_q04.outbox_state(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton IS TRUE),last_event_id bigint NOT NULL CHECK(last_event_id>=0),
 first_retained_id bigint NOT NULL CHECK(first_retained_id>=1 AND first_retained_id-1<=last_event_id));
INSERT INTO quasar_q04.outbox_state VALUES(true,0,1);
CREATE TABLE quasar_q04.outbox_events(
 id bigint PRIMARY KEY,domain text NOT NULL REFERENCES quasar_q04.data_revisions(domain) ON DELETE RESTRICT,
 revision bigint NOT NULL CHECK(revision>0),entity_type text NOT NULL,entity_id text NOT NULL,action text NOT NULL,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX outbox_events_created_at_idx ON quasar_q04.outbox_events(created_at);
CREATE FUNCTION quasar_q04.reject_counter_key_change() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN IF TG_OP='DELETE' OR NEW.singleton IS DISTINCT FROM OLD.singleton THEN RAISE EXCEPTION 'outbox singleton is immutable'; END IF; RETURN NEW; END $$;
ALTER FUNCTION quasar_q04.reject_counter_key_change() OWNER TO quasar_q04_owner;
CREATE TRIGGER outbox_counter_guard BEFORE UPDATE OR DELETE ON quasar_q04.outbox_state FOR EACH ROW EXECUTE FUNCTION quasar_q04.reject_counter_key_change();

-- Only this NOLOGIN owner can update the counter and insert outbox rows.
GRANT SELECT,UPDATE ON quasar_q04.outbox_state TO quasar_q04_outbox_owner;
GRANT INSERT,SELECT ON quasar_q04.outbox_events TO quasar_q04_outbox_owner;
GRANT SELECT ON quasar_q04.data_revisions TO quasar_q04_outbox_owner;
CREATE FUNCTION quasar_q04.append_outbox_batch(p_events jsonb)
RETURNS TABLE(first_event_id bigint,last_event_id bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,quasar_q04,pg_temp
AS $$
DECLARE n integer; old_id bigint; new_id bigint; item jsonb; d text; r bigint;
BEGIN
 IF jsonb_typeof(p_events)<>'array' OR jsonb_array_length(p_events)<1 OR jsonb_array_length(p_events)>100 THEN RAISE EXCEPTION 'batch must contain 1..100 events'; END IF;
 n:=jsonb_array_length(p_events);
 FOR item IN SELECT value FROM jsonb_array_elements(p_events) LOOP
  IF jsonb_typeof(item)<>'object' OR NOT (item ?& ARRAY['domain','revision','entity_type','entity_id','action','payload'])
   OR jsonb_typeof(item->'payload')<>'object' OR item->>'domain' NOT IN('campus','directory','map','navigation','conditions','events','announcements','identity')
   OR COALESCE(item->>'entity_type','')='' OR COALESCE(item->>'entity_id','')='' OR COALESCE(item->>'action','')='' THEN RAISE EXCEPTION 'invalid outbox item'; END IF;
  d:=item->>'domain'; r:=(item->>'revision')::bigint;
  IF NOT EXISTS(SELECT 1 FROM quasar_q04.data_revisions WHERE domain=d AND revision=r) THEN RAISE EXCEPTION 'revision does not match current domain revision'; END IF;
 END LOOP;
 SELECT s.last_event_id INTO old_id FROM quasar_q04.outbox_state s WHERE singleton FOR UPDATE;
 IF NOT FOUND OR old_id>9223372036854775807-n THEN RAISE EXCEPTION 'outbox counter missing or exhausted'; END IF;
 UPDATE quasar_q04.outbox_state s SET last_event_id=s.last_event_id+n WHERE singleton RETURNING s.last_event_id INTO new_id;
 INSERT INTO quasar_q04.outbox_events(id,domain,revision,entity_type,entity_id,action,payload)
 SELECT old_id+e.ord, e.value->>'domain',(e.value->>'revision')::bigint,e.value->>'entity_type',e.value->>'entity_id',e.value->>'action',e.value->'payload'
 FROM jsonb_array_elements(p_events) WITH ORDINALITY e(value,ord);
 PERFORM pg_catalog.pg_notify('quasar_outbox','wake');
 first_event_id:=old_id+1; last_event_id:=new_id; RETURN NEXT;
END $$;
ALTER FUNCTION quasar_q04.append_outbox_batch(jsonb) OWNER TO quasar_q04_outbox_owner;
REVOKE ALL ON FUNCTION quasar_q04.append_outbox_batch(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar_q04.append_outbox_batch(jsonb) TO quasar_q04_mutation_owner;

CREATE FUNCTION quasar_q04.record_mutation(p_actor text,p_domain text,p_entity_type text,p_entity_id text,p_action text,p_detail jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,quasar_q04,pg_temp AS $$
DECLARE v_revision bigint;
BEGIN
 UPDATE quasar_q04.data_revisions SET revision=revision+1 WHERE domain=p_domain RETURNING revision INTO v_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown revision domain'; END IF;
 INSERT INTO quasar_q04.audit_logs(actor_admin_id,domain,entity_type,entity_id,action,revision,details)
 VALUES(p_actor,p_domain,p_entity_type,p_entity_id,p_action,v_revision,p_detail);
 PERFORM quasar_q04.append_outbox_batch(jsonb_build_array(jsonb_build_object('domain',p_domain,'revision',v_revision,'entity_type',p_entity_type,'entity_id',p_entity_id,'action',p_action,'payload',p_detail)));
 RETURN v_revision;
END $$;
ALTER FUNCTION quasar_q04.record_mutation(text,text,text,text,text,jsonb) OWNER TO quasar_q04_mutation_owner;
REVOKE ALL ON FUNCTION quasar_q04.record_mutation(text,text,text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar_q04.record_mutation(text,text,text,text,text,jsonb) TO quasar_q04_mutation_owner;

-- Example enforced domain procedure. Production uses operation-specific procedures
-- built on this boundary; the API role gets no table DML.
GRANT SELECT,UPDATE ON quasar_q04.rooms TO quasar_q04_mutation_owner;
GRANT SELECT ON quasar_q04.admin_users TO quasar_q04_mutation_owner;
GRANT SELECT,UPDATE ON quasar_q04.data_revisions TO quasar_q04_mutation_owner;
GRANT INSERT ON quasar_q04.audit_logs TO quasar_q04_mutation_owner;
CREATE FUNCTION quasar_q04.set_room_availability(p_actor text,p_room text,p_expected_version integer,p_status text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,quasar_q04,pg_temp AS $$
DECLARE v_version integer;
BEGIN
 IF p_status NOT IN('open','restricted','closed','maintenance') THEN RAISE EXCEPTION 'invalid room status'; END IF;
 IF NOT EXISTS(SELECT 1 FROM quasar_q04.admin_users WHERE id=p_actor AND is_active AND role IN('super_admin','campus_editor','facilities_ops')) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 UPDATE quasar_q04.rooms SET availability=p_status,version=version+1 WHERE id=p_room AND version=p_expected_version RETURNING version INTO v_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing room or stale version' USING ERRCODE='40001'; END IF;
 PERFORM quasar_q04.record_mutation(p_actor,'directory','room',p_room,'availability_changed',jsonb_build_object('status',p_status,'version',v_version));
 RETURN v_version;
END $$;
ALTER FUNCTION quasar_q04.set_room_availability(text,text,integer,text) OWNER TO quasar_q04_mutation_owner;
REVOKE ALL ON FUNCTION quasar_q04.set_room_availability(text,text,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar_q04.set_room_availability(text,text,integer,text) TO quasar_q04_app;

-- Application role privileges are granted after all schema tables exist (below).
REVOKE ALL ON FUNCTION quasar_q04.append_outbox_batch(jsonb) FROM quasar_q04_app;
REVOKE ALL ON FUNCTION quasar_q04.record_mutation(text,text,text,text,text,jsonb) FROM quasar_q04_app;

-- Checks: see end of file after all tables and explicit grants are created.

-- Mandatory live validation not runnable in this file alone: fixture the IDs,
-- invoke set_room_availability under quasar_q04_app, then assert room version,
-- revision, audit row and outbox row commit together. Repeat inside ROLLBACK and
-- assert all four effects plus counter increment disappear. Two separate sessions
-- must prove writer B blocks on outbox_state until A commits/rolls back; multiple
-- item input must produce a contiguous ID range. Verify PUBLIC lacks EXECUTE,
-- owners are NOLOGIN, app cannot execute append directly, and no untrusted role
-- has CREATE on quasar_q04. For each event mutation, use an operation-specific
-- SECURITY DEFINER procedure that derives event_id from the stored resource and
-- calls the same ownership predicate; this contract only demonstrates the core
-- permission/outbox boundary and is not a full production schema.

-- Deferred event venue/node reciprocity: both writes may be temporarily unmatched
-- inside one transaction; at commit each event_venue node is a one-to-one pair.
CREATE FUNCTION quasar_q04.check_event_venue_node_pairs() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,quasar_q04,pg_temp AS $$
BEGIN
 IF EXISTS(
   SELECT 1 FROM quasar_q04.event_venues v
   WHERE v.event_node_id IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM quasar_q04.event_nav_nodes n
     WHERE n.event_id=v.event_id AND n.id=v.event_node_id AND n.kind='event_venue'
       AND n.venue_id=v.id AND n.building_id=v.building_id AND n.floor_id=v.floor_id AND n.floor_level=v.floor_level))
 OR EXISTS(
   SELECT 1 FROM quasar_q04.event_nav_nodes n
   WHERE n.kind='event_venue' AND NOT EXISTS(
     SELECT 1 FROM quasar_q04.event_venues v
     WHERE v.event_id=n.event_id AND v.id=n.venue_id AND v.event_node_id=n.id
       AND v.building_id=n.building_id AND v.floor_id=n.floor_id AND v.floor_level=n.floor_level)) THEN
   RAISE EXCEPTION 'event venue and event_venue node must be reciprocal in the same event and floor' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
ALTER FUNCTION quasar_q04.check_event_venue_node_pairs() OWNER TO quasar_q04_owner;
CREATE CONSTRAINT TRIGGER event_venue_pair_from_venue
 AFTER INSERT OR UPDATE OR DELETE ON quasar_q04.event_venues DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION quasar_q04.check_event_venue_node_pairs();
CREATE CONSTRAINT TRIGGER event_venue_pair_from_node
 AFTER INSERT OR UPDATE OR DELETE ON quasar_q04.event_nav_nodes DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION quasar_q04.check_event_venue_node_pairs();

-- Shared ownership predicate: API handlers derive actor from the authenticated
-- session; never accept it from a request body. Nested procedures first resolve
-- the stored resource's event_id and then call this predicate.
CREATE FUNCTION quasar_q04.assert_event_manager(p_actor text,p_event text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,quasar_q04,pg_temp AS $$
DECLARE actor_role text; active_user boolean; owner_id text;
BEGIN
 SELECT role,is_active INTO actor_role,active_user FROM quasar_q04.admin_users WHERE id=p_actor;
 IF NOT FOUND OR NOT active_user THEN RAISE EXCEPTION 'not found' USING ERRCODE='P0002'; END IF;
 IF actor_role='super_admin' THEN RETURN; END IF;
 SELECT owner_admin_id INTO owner_id FROM quasar_q04.events WHERE id=p_event;
 IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE='P0002'; END IF;
 IF actor_role='event_manager' AND (owner_id=p_actor OR EXISTS(
   SELECT 1 FROM quasar_q04.event_manager_assignments a JOIN quasar_q04.admin_users u ON u.id=a.manager_admin_id
   WHERE a.event_id=p_event AND a.manager_admin_id=p_actor AND a.active AND u.is_active)) THEN RETURN; END IF;
 RAISE EXCEPTION 'not found' USING ERRCODE='P0002';
END $$;
ALTER FUNCTION quasar_q04.assert_event_manager(text,text) OWNER TO quasar_q04_mutation_owner;
REVOKE ALL ON FUNCTION quasar_q04.assert_event_manager(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quasar_q04.assert_event_manager(text,text) TO quasar_q04_mutation_owner;
GRANT SELECT ON quasar_q04.events,quasar_q04.event_manager_assignments TO quasar_q04_mutation_owner;

-- Close the temporary CREATE window before any application object exists.
REVOKE CREATE ON SCHEMA quasar_q04 FROM quasar_q04_outbox_owner,quasar_q04_mutation_owner;

-- Session rows store only keyed digests, never bearer tokens. HMAC key material
-- stays in a secret manager; key_id supports current/previous key rotation.
CREATE TABLE quasar_q04.admin_sessions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text NOT NULL REFERENCES quasar_q04.admin_users(id) ON DELETE CASCADE,
 token_key_id text NOT NULL,token_hmac_sha256 char(64) NOT NULL CHECK(token_hmac_sha256 ~ '^[0-9a-f]{64}$'),
 csrf_hmac_sha256 char(64) NOT NULL CHECK(csrf_hmac_sha256 ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),idle_expires_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,
 revoked_at timestamptz NULL,UNIQUE(token_key_id,token_hmac_sha256),CHECK(idle_expires_at<=expires_at));

CREATE TABLE quasar_q04.media_assets(
 id text PRIMARY KEY,sha256 char(64) NOT NULL UNIQUE CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 mime_type text NOT NULL CHECK(mime_type IN('image/png','image/jpeg')),width_px int NOT NULL CHECK(width_px>0),
 height_px int NOT NULL CHECK(height_px>0),storage_key text NOT NULL UNIQUE);
CREATE TABLE quasar_q04.floor_asset_variants(
 id text PRIMARY KEY,floor_id text NOT NULL REFERENCES quasar_q04.floors(id) ON DELETE RESTRICT,
 asset_id text NOT NULL REFERENCES quasar_q04.media_assets(id) ON DELETE RESTRICT,
 variant text NOT NULL CHECK(variant IN('embedded_registered','overlay_sheet')),
 UNIQUE(floor_id,variant),UNIQUE(floor_id,id));
CREATE TABLE quasar_q04.floor_asset_reviews(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),floor_id text NOT NULL,variant_id text NOT NULL,
 embedded_sha256 char(64) NOT NULL CHECK(embedded_sha256 ~ '^[0-9a-f]{64}$'),
 overlay_sha256 char(64) NOT NULL CHECK(overlay_sha256 ~ '^[0-9a-f]{64}$'),
 reviewer_admin_id text NOT NULL REFERENCES quasar_q04.admin_users(id) ON DELETE RESTRICT,
 reviewed_at timestamptz NOT NULL DEFAULT now(),visual_result text NOT NULL CHECK(visual_result IN('pass','fail')),
 corner_alignment text NOT NULL CHECK(corner_alignment IN('pass','fail')),
 decision text NOT NULL CHECK(decision IN('approved','rejected')),rationale text NOT NULL,evidence_ref text NOT NULL,
 FOREIGN KEY(floor_id,variant_id) REFERENCES quasar_q04.floor_asset_variants(floor_id,id) ON DELETE RESTRICT,
 CHECK(decision<>'approved' OR (visual_result='pass' AND corner_alignment='pass')),
 UNIQUE(id,floor_id,variant_id,decision));
CREATE TABLE quasar_q04.floor_asset_selections(
 floor_id text PRIMARY KEY,variant_id text NOT NULL,review_id uuid NOT NULL,review_decision text NOT NULL DEFAULT 'approved' CHECK(review_decision='approved'),
 FOREIGN KEY(floor_id,variant_id) REFERENCES quasar_q04.floor_asset_variants(floor_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(review_id,floor_id,variant_id,review_decision) REFERENCES quasar_q04.floor_asset_reviews(id,floor_id,variant_id,decision) ON DELETE RESTRICT);
-- Do not seed floor_asset_selections: all seven source floors remain unselected.
GRANT USAGE,SELECT ON SEQUENCE quasar_q04.audit_logs_id_seq TO quasar_q04_mutation_owner;



-- Verify both manifest hashes before a visual review can be accepted.
CREATE FUNCTION quasar_q04.verify_floor_review_hashes() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,quasar_q04,pg_temp AS $$
DECLARE embedded char(64); overlay_hash char(64);
BEGIN
 SELECT a.sha256 INTO embedded FROM quasar_q04.floor_asset_variants v JOIN quasar_q04.media_assets a ON a.id=v.asset_id
 WHERE v.floor_id=NEW.floor_id AND v.variant='embedded_registered';
 SELECT a.sha256 INTO overlay_hash FROM quasar_q04.floor_asset_variants v JOIN quasar_q04.media_assets a ON a.id=v.asset_id
 WHERE v.floor_id=NEW.floor_id AND v.variant='overlay_sheet';
 IF embedded IS NULL OR overlay_hash IS NULL OR embedded<>NEW.embedded_sha256 OR overlay_hash<>NEW.overlay_sha256 THEN
  RAISE EXCEPTION 'review must bind both source hashes for the selected floor'; END IF;
 RETURN NEW;
END $$;
ALTER FUNCTION quasar_q04.verify_floor_review_hashes() OWNER TO quasar_q04_owner;
REVOKE ALL ON FUNCTION quasar_q04.verify_floor_review_hashes() FROM PUBLIC;
CREATE TRIGGER floor_review_hashes_guard BEFORE INSERT ON quasar_q04.floor_asset_reviews
FOR EACH ROW EXECUTE FUNCTION quasar_q04.verify_floor_review_hashes();


-- A permanent vertical transition is valid only when both endpoint nodes are
-- landings in the exact same building/core with compatible core kind:
-- lift edge -> lift core; stair edge -> stair or external_stair core.
-- Deferred constraint triggers on both nav_edges and nav_nodes allow paired
-- updates in one transaction while rejecting unpaired node/edge drift at COMMIT.
CREATE FUNCTION quasar_q04.check_vertical_edge_core() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,quasar_q04,pg_temp AS $$
BEGIN
 IF EXISTS(
   SELECT 1 FROM quasar_q04.nav_edges e
   WHERE e.kind IN('stair','lift') AND NOT EXISTS(
     SELECT 1 FROM quasar_q04.nav_nodes a JOIN quasar_q04.nav_nodes b ON b.id=e.node_b
     WHERE a.id=e.node_a AND a.building_id=e.building_id AND b.building_id=e.building_id
       AND a.kind=e.kind AND b.kind=e.kind
       AND a.core_id=e.core_id AND b.core_id=e.core_id
       AND a.core_kind=e.core_kind AND b.core_kind=e.core_kind
       AND ((e.kind='lift' AND e.core_kind='lift') OR (e.kind='stair' AND e.core_kind IN('stair','external_stair'))))) THEN
   RAISE EXCEPTION 'vertical edge endpoints must share a compatible typed permanent core';
 END IF;
 RETURN NULL;
END $$;
ALTER FUNCTION quasar_q04.check_vertical_edge_core() OWNER TO quasar_q04_owner;
REVOKE ALL ON FUNCTION quasar_q04.check_vertical_edge_core() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER vertical_edge_core_guard AFTER INSERT OR UPDATE ON quasar_q04.nav_edges
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION quasar_q04.check_vertical_edge_core();
CREATE CONSTRAINT TRIGGER vertical_node_edge_core_guard AFTER UPDATE ON quasar_q04.nav_nodes
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION quasar_q04.check_vertical_edge_core();

CREATE FUNCTION quasar_q04.reject_floor_review_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'floor asset review evidence is append-only'; END $$;
ALTER FUNCTION quasar_q04.reject_floor_review_mutation() OWNER TO quasar_q04_owner;
REVOKE ALL ON FUNCTION quasar_q04.reject_floor_review_mutation() FROM PUBLIC;
CREATE TRIGGER floor_asset_reviews_append_only BEFORE UPDATE OR DELETE ON quasar_q04.floor_asset_reviews
FOR EACH ROW EXECUTE FUNCTION quasar_q04.reject_floor_review_mutation();

-- Explicit least-privilege application grants after all objects exist.
-- Never grant broad SELECT ON ALL TABLES (which would expose admin_users).
ALTER DEFAULT PRIVILEGES FOR ROLE quasar_q04_owner IN SCHEMA quasar_q04 REVOKE ALL ON TABLES FROM PUBLIC, quasar_q04_app;
ALTER DEFAULT PRIVILEGES FOR ROLE quasar_q04_owner IN SCHEMA quasar_q04 REVOKE ALL ON FUNCTIONS FROM PUBLIC, quasar_q04_app;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON ALL TABLES IN SCHEMA quasar_q04 FROM quasar_q04_app;
REVOKE ALL ON TABLE quasar_q04.admin_users FROM quasar_q04_app;
GRANT SELECT (id, role, is_active) ON TABLE quasar_q04.admin_users TO quasar_q04_app;
GRANT SELECT ON TABLE
 quasar_q04.buildings, quasar_q04.floors, quasar_q04.rooms, quasar_q04.vertical_cores,
 quasar_q04.vertical_core_landings, quasar_q04.nav_nodes, quasar_q04.nav_edges,
 quasar_q04.events, quasar_q04.event_manager_assignments, quasar_q04.event_venues,
 quasar_q04.event_nav_nodes, quasar_q04.event_nav_edges, quasar_q04.temporary_conditions,
 quasar_q04.qr_identities, quasar_q04.data_revisions, quasar_q04.audit_logs,
 quasar_q04.outbox_state, quasar_q04.outbox_events, quasar_q04.admin_sessions,
 quasar_q04.media_assets, quasar_q04.floor_asset_variants, quasar_q04.floor_asset_reviews,
 quasar_q04.floor_asset_selections
TO quasar_q04_app;

-- Expected-denial and post-grant read checks under quasar_q04_app.
SET ROLE quasar_q04_app;
DO $$ BEGIN
 PERFORM 1 FROM quasar_q04.admin_sessions LIMIT 1;
 PERFORM 1 FROM quasar_q04.floor_asset_selections LIMIT 1;
 PERFORM id, role, is_active FROM quasar_q04.admin_users LIMIT 1;
 BEGIN INSERT INTO quasar_q04.outbox_events(id,domain,revision,entity_type,entity_id,action,payload) VALUES(991,'directory',1,'x','x','x','{}'); RAISE EXCEPTION 'direct outbox write was permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE quasar_q04.outbox_state SET last_event_id=last_event_id+1; RAISE EXCEPTION 'counter update was permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE quasar_q04.rooms SET availability='closed'; RAISE EXCEPTION 'unpaired domain write was permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO quasar_q04.floor_asset_reviews(floor_id,variant_id,embedded_sha256,overlay_sha256,reviewer_admin_id,visual_result,corner_alignment,decision,rationale,evidence_ref) VALUES('F0','v',repeat('a',64),repeat('b',64),'u','pass','pass','approved','r','e'); RAISE EXCEPTION 'direct review write was permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;


-- Phase 0.4.2 map-domain regression guidance (not executed by this contract):
-- `map` is seeded in data_revisions and accepted by append_outbox_batch.
-- This artifact intentionally does not invent a partial map mutation procedure.
-- After Phase 1 supplies the real approved floor/map mutation procedure, run it
-- as quasar_q04_app and assert its map row, `data_revisions('map')`, audit row,
-- and outbox event (domain='map', matching revision, object payload) commit
-- together. Repeat in an explicit transaction followed by ROLLBACK and assert
-- all those effects and the counter return to baseline. Invoke the same real
-- procedure for all eight allowed domains and verify each event references its
-- own revision. To test unknown-domain rejection without app DML, a controlled
-- validation harness may SET ROLE quasar_q04_mutation_owner and call
-- append_outbox_batch with a well-formed `not_a_domain` event; require an error
-- and unchanged counter/outbox. Never grant the internal function to the app.
