import { randomUUID } from 'node:crypto';
import type { Phase67Repository } from '../db/phase6-7-pg';
import { hasPermission } from '../security/rbac';
import { AdminError } from './admin';
import type { AuthenticatedAdmin } from './auth';

const VALID_OUTCOMES = new Set(['completed', 'assisted', 'abandoned', 'blocked']);
const VALID_ANALYTICS_EVENTS = new Set([
  'route_computed', 'qr_resolved', 'search_executed', 'floor_viewed', 'accessibility_toggled', 'event_viewed',
]);
const VALID_QR_TYPES = new Set(['room', 'entrance', 'event_venue', 'custom']);

export function createPhase67Service(repo: Phase67Repository) {
  return {
    async resolveQr(code: string) {
      const trimmed = code.trim();
      if (!trimmed || trimmed.length > 120) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid QR code');
      }
      const res = await repo.resolveQr(trimmed);
      if (res.qr) {
        const deepLink =
          res.qr.target_type === 'room' && res.qr.room_id ? `/?view=navigate&to=${encodeURIComponent(res.qr.room_id)}`
          : res.qr.target_type === 'entrance' && res.qr.entrance_node_id ? `/?view=navigate&from=${encodeURIComponent(res.qr.entrance_node_id)}`
          : res.qr.target_type === 'event_venue' && res.qr.event_venue_id ? `/?view=navigate&venue=${encodeURIComponent(res.qr.event_venue_id)}`
          : res.qr.custom_path ?? '/';
        return {
          code: res.qr.code,
          label: res.qr.label,
          targetType: res.qr.target_type,
          roomId: res.qr.room_id,
          entranceNodeId: res.qr.entrance_node_id,
          eventVenueId: res.qr.event_venue_id,
          customPath: res.qr.custom_path,
          deepLink,
        };
      }
      const fallbackRoomId = res.aliasRoomId ?? res.directRoomId;
      if (fallbackRoomId) {
        return {
          code: trimmed,
          label: `Room ${fallbackRoomId}`,
          targetType: 'room' as const,
          roomId: fallbackRoomId,
          entranceNodeId: null,
          eventVenueId: null,
          customPath: null,
          deepLink: `/?view=navigate&to=${encodeURIComponent(fallbackRoomId)}`,
        };
      }
      return null;
    },

    listQrIdentities(limit = 200) {
      return repo.listQrIdentities(limit);
    },

    async upsertQrIdentity(
      actor: AuthenticatedAdmin,
      input: {
        id?: string; code: string; label: string; targetType: string;
        roomId?: string | null; entranceNodeId?: string | null; eventVenueId?: string | null; customPath?: string | null;
      },
    ) {
      const perm = input.targetType === 'event_venue' ? 'events:write' : 'room:metadata:write';
      if (!hasPermission(actor.role, perm)) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      if (!VALID_QR_TYPES.has(input.targetType) || !input.code.trim() || !input.label.trim()) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid QR identity payload');
      }
      const id = input.id?.trim() || `qr-${randomUUID().slice(0, 8)}`;
      await repo.upsertQrIdentity({
        actorId: actor.userId,
        id,
        code: input.code.trim(),
        label: input.label.trim(),
        targetType: input.targetType,
        roomId: input.roomId ?? null,
        entranceNodeId: input.entranceNodeId ?? null,
        eventVenueId: input.eventVenueId ?? null,
        customPath: input.customPath ?? null,
      });
      return { id, code: input.code.trim().toUpperCase() };
    },

    listVisitorProfiles() {
      return repo.listVisitorProfiles();
    },

    async recordResearchObservation(input: {
      participantType: string; scenario: string; outcome: string;
      durationSeconds?: number | null; notes: string; floorLevel?: number | null;
    }) {
      if (typeof input.participantType !== 'string' || !input.participantType.trim() ||
          typeof input.scenario !== 'string' || !input.scenario.trim() ||
          !VALID_OUTCOMES.has(input.outcome) ||
          typeof input.notes !== 'string' || !input.notes.trim() || input.notes.length > 2000) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid research observation');
      }
      const id = await repo.recordResearchObservation({
        participantType: input.participantType.trim(),
        scenario: input.scenario.trim(),
        outcome: input.outcome,
        durationSeconds: input.durationSeconds ?? null,
        notes: input.notes.trim(),
        floorLevel: input.floorLevel ?? null,
      });
      return { id };
    },

    async recordUsabilityTestSession(input: {
      personaSlug: string; taskName: string; success: boolean;
      susScore?: number | null; feedback?: string | null;
    }) {
      if (typeof input.personaSlug !== 'string' || !input.personaSlug.trim() ||
          typeof input.taskName !== 'string' || !input.taskName.trim() ||
          typeof input.success !== 'boolean') {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid usability test session');
      }
      if (input.susScore !== undefined && input.susScore !== null &&
          (!Number.isInteger(input.susScore) || input.susScore < 0 || input.susScore > 100)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'susScore must be 0..100');
      }
      const id = await repo.recordUsabilityTestSession({
        personaSlug: input.personaSlug.trim(),
        taskName: input.taskName.trim(),
        success: input.success,
        susScore: input.susScore ?? null,
        feedback: input.feedback ?? null,
      });
      return { id };
    },

    async recordAnalyticsEvent(input: {
      eventName: string; floorLevel?: number | null; targetType?: string | null; accessible?: boolean | null;
    }) {
      if (!VALID_ANALYTICS_EVENTS.has(input.eventName)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Unsupported analytics event');
      }
      const id = await repo.recordAnalyticsEvent({
        eventName: input.eventName,
        floorLevel: input.floorLevel ?? null,
        targetType: input.targetType ?? null,
        accessible: input.accessible ?? null,
      });
      return { id };
    },

    getAnalyticsSummary(actor: AuthenticatedAdmin) {
      if (!hasPermission(actor.role, 'revisions:read')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      return repo.getAnalyticsSummary();
    },
  };
}

export type Phase67Service = ReturnType<typeof createPhase67Service>;
