import type { createCampusClient } from './application';

type CampusClient = ReturnType<typeof createCampusClient>;

export interface QrIdentityRow {
  id: string;
  code: string;
  label: string;
  target_type: 'room' | 'entrance' | 'event_venue' | 'custom';
  room_id: string | null;
  entrance_node_id: string | null;
  event_venue_id: string | null;
  custom_path: string | null;
  is_active: boolean;
}

export interface VisitorProfileRow {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  recommended_entry_node_id: string | null;
  accessible_default: boolean;
  checklist_json: unknown;
  highlights_json: unknown;
  sort_order: number;
}

export interface Phase67Repository {
  resolveQr(code: string): Promise<{
    qr: QrIdentityRow | null;
    aliasRoomId: string | null;
    directRoomId: string | null;
  }>;
  listQrIdentities(limit?: number): Promise<QrIdentityRow[]>;
  upsertQrIdentity(input: {
    actorId: string; id: string; code: string; label: string; targetType: string;
    roomId: string | null; entranceNodeId: string | null; eventVenueId: string | null; customPath: string | null;
  }): Promise<string>;
  listVisitorProfiles(): Promise<VisitorProfileRow[]>;
  recordResearchObservation(input: {
    participantType: string; scenario: string; outcome: string;
    durationSeconds: number | null; notes: string; floorLevel: number | null;
  }): Promise<string>;
  recordUsabilityTestSession(input: {
    personaSlug: string; taskName: string; success: boolean;
    susScore: number | null; feedback: string | null;
  }): Promise<string>;
  recordAnalyticsEvent(input: {
    eventName: string; floorLevel: number | null; targetType: string | null; accessible: boolean | null;
  }): Promise<string>;
  getAnalyticsSummary(): Promise<{
    totalEvents: number;
    byEventName: Array<{ event_name: string; count: number }>;
    researchObservationsCount: number;
    usabilityTestsCount: number;
    usabilityPassRate: number | null;
  }>;
}

export function createPgPhase67Repository(db: CampusClient): Phase67Repository {
  return {
    async resolveQr(code: string) {
      const normalized = code.trim();
      const upper = normalized.toUpperCase();
      const [qrRows, aliasRows, roomRows] = await Promise.all([
        db.$queryRaw<QrIdentityRow[]>`
          SELECT id, code, label, target_type, room_id, entrance_node_id, event_venue_id, custom_path, is_active
          FROM quasar.qr_identities
          WHERE is_active AND code = ${upper}
          LIMIT 1
        `,
        db.$queryRaw<Array<{ room_id: string }>>`
          SELECT room_id FROM quasar.room_aliases WHERE lower(alias) = lower(${normalized}) LIMIT 1
        `,
        db.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM quasar.rooms WHERE id = ${normalized} OR lower(room_no) = lower(${normalized}) LIMIT 2
        `,
      ]);
      return {
        qr: qrRows[0] ?? null,
        aliasRoomId: aliasRows[0]?.room_id ?? null,
        directRoomId: roomRows.length === 1 ? roomRows[0].id : null,
      };
    },

    async listQrIdentities(limit = 200) {
      return db.$queryRaw<QrIdentityRow[]>`
        SELECT id, code, label, target_type, room_id, entrance_node_id, event_venue_id, custom_path, is_active
        FROM quasar.qr_identities
        WHERE is_active
        ORDER BY target_type ASC, code ASC
        LIMIT ${limit}::integer
      `;
    },

    async upsertQrIdentity(input) {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.upsert_qr_identity(
          ${input.actorId}, ${input.id}, ${input.code}, ${input.label}, ${input.targetType},
          ${input.roomId}, ${input.entranceNodeId}, ${input.eventVenueId}, ${input.customPath}
        ) AS id
      `;
      return rows[0].id;
    },

    async listVisitorProfiles() {
      return db.$queryRaw<VisitorProfileRow[]>`
        SELECT id, slug, title, subtitle, recommended_entry_node_id, accessible_default,
               checklist_json, highlights_json, sort_order
        FROM quasar.visitor_profiles
        ORDER BY sort_order ASC, id ASC
      `;
    },

    async recordResearchObservation(input) {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.record_research_observation(
          ${input.participantType}, ${input.scenario}, ${input.outcome},
          ${input.durationSeconds}::integer, ${input.notes}, ${input.floorLevel}::integer
        )::text AS id
      `;
      return rows[0].id;
    },

    async recordUsabilityTestSession(input) {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.record_usability_test_session(
          ${input.personaSlug}, ${input.taskName}, ${input.success}::boolean,
          ${input.susScore}::integer, ${input.feedback}
        )::text AS id
      `;
      return rows[0].id;
    },

    async recordAnalyticsEvent(input) {
      const rows = await db.$queryRaw<Array<{ id: bigint }>>`
        SELECT quasar.record_analytics_event(
          ${input.eventName}, ${input.floorLevel}::integer, ${input.targetType}, ${input.accessible}::boolean
        ) AS id
      `;
      return rows[0].id.toString();
    },

    async getAnalyticsSummary() {
      const [byEvent, obsCount, usabStats] = await Promise.all([
        db.$queryRaw<Array<{ event_name: string; count: bigint }>>`
          SELECT event_name, COUNT(*)::bigint AS count
          FROM quasar.analytics_events
          GROUP BY event_name
          ORDER BY count DESC, event_name ASC
        `,
        db.$queryRaw<Array<{ count: bigint }>>`
          SELECT COUNT(*)::bigint AS count FROM quasar.research_observations
        `,
        db.$queryRaw<Array<{ total: bigint; passed: bigint }>>`
          SELECT COUNT(*)::bigint AS total,
                 COUNT(*) FILTER (WHERE success)::bigint AS passed
          FROM quasar.usability_test_sessions
        `,
      ]);
      const byEventName = byEvent.map(r => ({ event_name: r.event_name, count: Number(r.count) }));
      const totalEvents = byEventName.reduce((s, x) => s + x.count, 0);
      const totalUsab = Number(usabStats[0]?.total ?? 0);
      const passedUsab = Number(usabStats[0]?.passed ?? 0);
      return {
        totalEvents,
        byEventName,
        researchObservationsCount: Number(obsCount[0]?.count ?? 0),
        usabilityTestsCount: totalUsab,
        usabilityPassRate: totalUsab > 0 ? Math.round((passedUsab / totalUsab) * 1000) / 10 : null,
      };
    },
  };
}
