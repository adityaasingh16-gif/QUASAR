import type { createCampusClient } from './application';
import type { AppliedConditionRef, EventOverlayGraph } from '../services/route-engine';

type CampusClient = ReturnType<typeof createCampusClient>;

export interface EventRow {
  id: string;
  title: string;
  description: string | null;
  created_by: string;
  owner_admin_id: string;
  status: string;
  starts_at: Date;
  ends_at: Date;
  version: number;
}

export interface EventVenueRow {
  id: string;
  event_id: string;
  building_id: string;
  floor_id: string;
  floor_level: number;
  name: string;
  category: string;
  description: string | null;
  room_id: string | null;
  event_node_id: string | null;
}

export interface TemporaryConditionRow {
  id: string;
  event_id: string | null;
  condition_type: string;
  room_id: string | null;
  edge_id: string | null;
  node_id: string | null;
  node_kind: string | null;
  core_id: string | null;
  core_kind: string | null;
  event_node_id: string | null;
  event_edge_id: string | null;
  title: string;
  reason: string | null;
  status: string;
  effective_start: Date;
  effective_end: Date;
  created_by: string;
  version: number;
}

export interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  severity: string;
  floor_level: number | null;
  event_id: string | null;
  status: string;
  effective_start: Date;
  effective_end: Date;
  created_by: string;
  version: number;
}

export interface OutboxEventRow {
  id: string;
  domain: string;
  revision: string;
  entity_type: string;
  entity_id: string;
  action: string;
  payload: unknown;
  created_at: Date;
}

export interface Phase5Repository {
  listEvents(params: { status?: string; q?: string }): Promise<EventRow[]>;
  getEventDetail(eventId: string): Promise<{
    event: EventRow;
    venues: EventVenueRow[];
    nodes: Array<{ id: string; floor_level: number; x: number; z: number; kind: string; venue_id: string | null }>;
    edges: Array<{ id: string; a_id: string; b_id: string; distance_m: number; via_json: unknown }>;
  } | null>;
  listActiveConditions(eventId?: string): Promise<TemporaryConditionRow[]>;
  listAdminConditions(): Promise<TemporaryConditionRow[]>;
  listActiveAnnouncements(floorLevel?: number, eventId?: string): Promise<AnnouncementRow[]>;
  listAdminAnnouncements(): Promise<AnnouncementRow[]>;
  getRouteOverlay(eventId?: string): Promise<{
    conditionsRevision: number;
    eventsRevision: number;
    appliedConditions: AppliedConditionRef[];
    eventGraph: EventOverlayGraph | null;
  }>;
  createEvent(input: {
    actorId: string; id: string; title: string; description: string | null;
    ownerAdminId: string | null; startsAt: string; endsAt: string;
  }): Promise<string>;
  updateEventStatus(actorId: string, eventId: string, expectedVersion: number, status: string): Promise<number>;
  assignEventManager(actorId: string, eventId: string, managerAdminId: string, active: boolean): Promise<void>;
  upsertEventVenueWithNode(input: {
    actorId: string; eventId: string; venueId: string; buildingId: string; floorId: string; floorLevel: number;
    name: string; category: string; description: string | null; roomId: string | null;
    nodeId: string | null; x: number | null; z: number | null;
  }): Promise<string>;
  createEventEdge(input: {
    actorId: string; eventId: string; edgeId: string; aKind: 'permanent' | 'event'; aId: string;
    bKind: 'permanent' | 'event'; bId: string; distanceM: number; viaJson: unknown;
  }): Promise<string>;
  createTemporaryCondition(input: {
    actorId: string; id: string; eventId: string | null; conditionType: string;
    roomId: string | null; edgeId: string | null; nodeId: string | null; coreId: string | null;
    eventNodeId: string | null; eventEdgeId: string | null; title: string; reason: string | null;
    effectiveStart: string; effectiveEnd: string;
  }): Promise<string>;
  cancelTemporaryCondition(actorId: string, id: string, expectedVersion: number): Promise<number>;
  createAnnouncement(input: {
    actorId: string; id: string; title: string; body: string; severity: string;
    floorLevel: number | null; eventId: string | null; effectiveStart: string; effectiveEnd: string;
  }): Promise<string>;
  cancelAnnouncement(actorId: string, id: string, expectedVersion: number): Promise<number>;
  runLifecycleTick(batchLimit?: number): Promise<number>;
  readOutboxState(): Promise<{ lastEventId: bigint; firstRetainedId: bigint }>;
  readOutboxEventsAfter(lastId: bigint, limit?: number): Promise<OutboxEventRow[]>;
  readDomainRevisions(): Promise<Record<string, number>>;
}

export function createPgPhase5Repository(db: CampusClient): Phase5Repository {
  return {
    async listEvents({ status, q }) {
      const pattern = q ? `%${q.trim()}%` : null;
      return db.$queryRaw<EventRow[]>`
        SELECT id, title, description, created_by, owner_admin_id, status, starts_at, ends_at, version
        FROM quasar.events
        WHERE (${status ?? null}::text IS NULL OR status = ${status ?? null}::text)
          AND (${pattern}::text IS NULL OR title ILIKE ${pattern} OR COALESCE(description, '') ILIKE ${pattern})
        ORDER BY starts_at ASC, id ASC
        LIMIT 100
      `;
    },

    async getEventDetail(eventId: string) {
      const events = await db.$queryRaw<EventRow[]>`
        SELECT id, title, description, created_by, owner_admin_id, status, starts_at, ends_at, version
        FROM quasar.events WHERE id = ${eventId} LIMIT 1
      `;
      const event = events[0];
      if (!event) return null;

      const [venues, nodes, edges] = await Promise.all([
        db.$queryRaw<EventVenueRow[]>`
          SELECT id, event_id, building_id, floor_id, floor_level, name, category, description, room_id, event_node_id
          FROM quasar.event_venues WHERE event_id = ${eventId} ORDER BY floor_level ASC, name ASC
        `,
        db.$queryRaw<Array<{ id: string; floor_level: number; x: number; z: number; kind: string; venue_id: string | null }>>`
          SELECT id, floor_level, x, z, kind, venue_id
          FROM quasar.event_nav_nodes WHERE event_id = ${eventId} ORDER BY id ASC
        `,
        db.$queryRaw<Array<{ id: string; a_id: string; b_id: string; distance_m: number; via_json: unknown }>>`
          SELECT id,
                 COALESCE(a_perm_id, a_event_id) AS a_id,
                 COALESCE(b_perm_id, b_event_id) AS b_id,
                 distance_m, via_json
          FROM quasar.event_nav_edges WHERE event_id = ${eventId} ORDER BY id ASC
        `,
      ]);
      return { event, venues, nodes, edges };
    },

    async listActiveConditions(eventId?: string) {
      return db.$queryRaw<TemporaryConditionRow[]>`
        SELECT id, event_id, condition_type, room_id, edge_id, node_id, node_kind,
               core_id, core_kind, event_node_id, event_edge_id, title, reason,
               status, effective_start, effective_end, created_by, version
        FROM quasar.temporary_conditions
        WHERE status IN ('scheduled','active')
          AND effective_start <= now()
          AND effective_end > now()
          AND (event_id IS NULL OR (${eventId ?? null}::text IS NOT NULL AND event_id = ${eventId ?? null}::text))
        ORDER BY effective_start ASC, id ASC
      `;
    },

    async listAdminConditions() {
      return db.$queryRaw<TemporaryConditionRow[]>`
        SELECT id, event_id, condition_type, room_id, edge_id, node_id, node_kind,
               core_id, core_kind, event_node_id, event_edge_id, title, reason,
               status, effective_start, effective_end, created_by, version
        FROM quasar.temporary_conditions
        ORDER BY effective_start DESC, id ASC
        LIMIT 200
      `;
    },

    async listActiveAnnouncements(floorLevel?: number, eventId?: string) {
      return db.$queryRaw<AnnouncementRow[]>`
        SELECT id, title, body, severity, floor_level, event_id, status,
               effective_start, effective_end, created_by, version
        FROM quasar.announcements
        WHERE status IN ('scheduled','active')
          AND effective_start <= now()
          AND effective_end > now()
          AND (${floorLevel ?? null}::integer IS NULL OR floor_level IS NULL OR floor_level = ${floorLevel ?? null}::integer)
          AND (event_id IS NULL OR (${eventId ?? null}::text IS NOT NULL AND event_id = ${eventId ?? null}::text))
        ORDER BY CASE severity WHEN 'urgent' THEN 0 WHEN 'warning' THEN 1 WHEN 'notice' THEN 2 ELSE 3 END,
                 effective_start DESC, id ASC
        LIMIT 50
      `;
    },

    async listAdminAnnouncements() {
      return db.$queryRaw<AnnouncementRow[]>`
        SELECT id, title, body, severity, floor_level, event_id, status,
               effective_start, effective_end, created_by, version
        FROM quasar.announcements
        ORDER BY effective_start DESC, id ASC
        LIMIT 200
      `;
    },

    async getRouteOverlay(eventId?: string) {
      const [revs, activeConds, eventDetail] = await Promise.all([
        db.$queryRaw<Array<{ domain: string; revision: bigint }>>`
          SELECT domain, revision FROM quasar.data_revisions WHERE domain IN ('conditions','events')
        `,
        this.listActiveConditions(eventId),
        eventId ? this.getEventDetail(eventId) : Promise.resolve(null),
      ]);

      const revMap = new Map(revs.map(r => [r.domain, Number(r.revision)]));
      let eventGraph: EventOverlayGraph | null = null;
      if (eventDetail && (eventDetail.event.status === 'active' || (
        eventDetail.event.status === 'scheduled' &&
        eventDetail.event.starts_at.getTime() <= Date.now() &&
        eventDetail.event.ends_at.getTime() > Date.now()
      ))) {
        eventGraph = {
          eventId: eventDetail.event.id,
          venues: eventDetail.venues.map(v => ({
            id: v.id, name: v.name, roomId: v.room_id, eventNodeId: v.event_node_id,
          })),
          nodes: eventDetail.nodes.map(n => ({
            id: n.id, floor: n.floor_level, x: n.x, z: n.z, kind: n.kind, ref: n.venue_id,
          })),
          edges: eventDetail.edges.map(e => ({
            id: e.id, a: e.a_id, b: e.b_id, kind: 'corridor', m: e.distance_m, accessible: true,
            ...(Array.isArray(e.via_json) ? { via: e.via_json as number[][] } : {}),
          })),
        };
      }

      return {
        conditionsRevision: revMap.get('conditions') ?? 1,
        eventsRevision: revMap.get('events') ?? 1,
        appliedConditions: activeConds.map(c => ({
          id: c.id,
          conditionType: c.condition_type,
          title: c.title,
          roomId: c.room_id,
          edgeId: c.edge_id,
          nodeId: c.node_id,
          coreId: c.core_id,
          eventNodeId: c.event_node_id,
          eventEdgeId: c.event_edge_id,
        })),
        eventGraph,
      };
    },

    async createEvent(input) {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.create_event(
          ${input.actorId}, ${input.id}, ${input.title}, ${input.description},
          ${input.ownerAdminId}, ${input.startsAt}::timestamptz, ${input.endsAt}::timestamptz
        ) AS id
      `;
      return rows[0].id;
    },

    async updateEventStatus(actorId, eventId, expectedVersion, status) {
      const rows = await db.$queryRaw<Array<{ version: number }>>`
        SELECT quasar.update_event_status(${actorId}, ${eventId}, ${expectedVersion}::integer, ${status}) AS version
      `;
      return rows[0].version;
    },

    async assignEventManager(actorId, eventId, managerAdminId, active) {
      await db.$executeRaw`
        SELECT quasar.assign_event_manager(${actorId}, ${eventId}, ${managerAdminId}, ${active}::boolean)
      `;
    },

    async upsertEventVenueWithNode(input) {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.upsert_event_venue_with_node(
          ${input.actorId}, ${input.eventId}, ${input.venueId},
          ${input.buildingId}, ${input.floorId}, ${input.floorLevel}::integer,
          ${input.name}, ${input.category}, ${input.description},
          ${input.roomId}, ${input.nodeId}, ${input.x}::float8, ${input.z}::float8
        ) AS id
      `;
      return rows[0].id;
    },

    async createEventEdge(input) {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.create_event_edge(
          ${input.actorId}, ${input.eventId}, ${input.edgeId},
          ${input.aKind}, ${input.aId}, ${input.bKind}, ${input.bId},
          ${input.distanceM}::float8, ${input.viaJson === null ? null : JSON.stringify(input.viaJson)}::jsonb
        ) AS id
      `;
      return rows[0].id;
    },

    async createTemporaryCondition(input) {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.create_temporary_condition(
          ${input.actorId}, ${input.id}, ${input.eventId}, ${input.conditionType},
          ${input.roomId}, ${input.edgeId}, ${input.nodeId}, ${input.coreId},
          ${input.eventNodeId}, ${input.eventEdgeId},
          ${input.title}, ${input.reason},
          ${input.effectiveStart}::timestamptz, ${input.effectiveEnd}::timestamptz
        ) AS id
      `;
      return rows[0].id;
    },

    async cancelTemporaryCondition(actorId, id, expectedVersion) {
      const rows = await db.$queryRaw<Array<{ version: number }>>`
        SELECT quasar.cancel_temporary_condition(${actorId}, ${id}, ${expectedVersion}::integer) AS version
      `;
      return rows[0].version;
    },

    async createAnnouncement(input) {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.create_announcement(
          ${input.actorId}, ${input.id}, ${input.title}, ${input.body}, ${input.severity},
          ${input.floorLevel}::integer, ${input.eventId},
          ${input.effectiveStart}::timestamptz, ${input.effectiveEnd}::timestamptz
        ) AS id
      `;
      return rows[0].id;
    },

    async cancelAnnouncement(actorId, id, expectedVersion) {
      const rows = await db.$queryRaw<Array<{ version: number }>>`
        SELECT quasar.cancel_announcement(${actorId}, ${id}, ${expectedVersion}::integer) AS version
      `;
      return rows[0].version;
    },

    async runLifecycleTick(batchLimit = 100) {
      const rows = await db.$queryRaw<Array<{ n: number }>>`
        SELECT quasar.run_lifecycle_tick(${batchLimit}::integer) AS n
      `;
      return rows[0]?.n ?? 0;
    },

    async readOutboxState() {
      const rows = await db.$queryRaw<Array<{ last_event_id: bigint; first_retained_id: bigint }>>`
        SELECT last_event_id, first_retained_id FROM quasar.outbox_state WHERE singleton
      `;
      return {
        lastEventId: BigInt(rows[0]?.last_event_id ?? 0),
        firstRetainedId: BigInt(rows[0]?.first_retained_id ?? 1),
      };
    },

    async readOutboxEventsAfter(lastId: bigint, limit = 100) {
      const rows = await db.$queryRaw<Array<{
        id: bigint; domain: string; revision: bigint; entity_type: string;
        entity_id: string; action: string; payload: unknown; created_at: Date;
      }>>`
        SELECT id, domain, revision, entity_type, entity_id, action, payload, created_at
        FROM quasar.outbox_events
        WHERE id > ${lastId.toString()}::bigint
        ORDER BY id ASC
        LIMIT ${limit}::integer
      `;
      return rows.map(r => ({
        id: r.id.toString(),
        domain: r.domain,
        revision: r.revision.toString(),
        entity_type: r.entity_type,
        entity_id: r.entity_id,
        action: r.action,
        payload: r.payload,
        created_at: r.created_at,
      }));
    },

    async readDomainRevisions() {
      const rows = await db.$queryRaw<Array<{ domain: string; revision: bigint }>>`
        SELECT domain, revision FROM quasar.data_revisions ORDER BY domain ASC
      `;
      const out: Record<string, number> = {};
      for (const r of rows) out[r.domain] = Number(r.revision);
      return out;
    },
  };
}
