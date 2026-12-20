import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import type { OutboxEventRow, Phase5Repository } from '../db/phase5-pg';
import { hasPermission } from '../security/rbac';
import { AdminError } from './admin';
import type { AuthenticatedAdmin } from './auth';

function extractPgSqlState(error: unknown): string | undefined {
  const err = error as {
    code?: string;
    cause?: { code?: string; originalCode?: string };
    meta?: { code?: string; driverAdapterError?: { cause?: { originalCode?: string; code?: string } } };
    message?: string;
  };
  const direct = err?.meta?.driverAdapterError?.cause?.originalCode
    ?? err?.meta?.driverAdapterError?.cause?.code
    ?? err?.meta?.code
    ?? err?.cause?.originalCode
    ?? err?.cause?.code;
  if (direct) return direct;
  if (err?.code && err.code !== 'P2010') return err.code;
  const match = typeof err?.message === 'string' ? err.message.match(/Code:\s*`([0-9A-Z]{5})`/) : null;
  return match?.[1];
}

function mapPhase5Error(error: unknown): never {
  if (error instanceof AdminError) throw error;
  const code = extractPgSqlState(error);
  if (code === '40001') throw new AdminError(409, 'VERSION_CONFLICT', 'Resource does not exist or version is stale');
  if (code === '42501') throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
  if (code === '23505') throw new AdminError(409, 'CONFLICT', 'Duplicate resource');
  if (code === '23503' || code === '23514' || code === '22023') {
    throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid domain reference or constraint');
  }
  throw error;
}

const VALID_EVENT_STATUS = new Set(['scheduled', 'active', 'expired', 'cancelled']);
const VALID_COND_TYPES = new Set(['closure', 'lift_outage', 'stair_closure', 'ramp_closure', 'diversion']);
const VALID_SEVERITIES = new Set(['info', 'notice', 'warning', 'urgent']);

export function createPhase5Service(repo: Phase5Repository) {
  return {
    listEvents(params: { status?: string; q?: string }) {
      if (params.status && !VALID_EVENT_STATUS.has(params.status)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid event status');
      }
      return repo.listEvents(params);
    },

    getEventDetail(eventId: string) {
      return repo.getEventDetail(eventId);
    },

    listActiveConditions(eventId?: string) {
      return repo.listActiveConditions(eventId);
    },

    listActiveAnnouncements(floorLevel?: number, eventId?: string) {
      return repo.listActiveAnnouncements(floorLevel, eventId);
    },

    getRouteOverlay(eventId?: string) {
      return repo.getRouteOverlay(eventId);
    },

    async createEvent(
      actor: AuthenticatedAdmin,
      input: { title: string; description?: string | null; ownerAdminId?: string | null; startsAt: string; endsAt: string; id?: string },
    ) {
      if (!hasPermission(actor.role, 'events:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 200) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid title');
      }
      const id = input.id?.trim() || `evt-${randomUUID().slice(0, 8)}`;
      try {
        await repo.createEvent({
          actorId: actor.userId,
          id,
          title: input.title.trim(),
          description: input.description ?? null,
          ownerAdminId: input.ownerAdminId ?? null,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
        });
        return await repo.getEventDetail(id);
      } catch (error) {
        mapPhase5Error(error);
      }
    },

    async updateEventStatus(actor: AuthenticatedAdmin, eventId: string, expectedVersion: number, status: string) {
      if (!hasPermission(actor.role, 'events:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      if (!VALID_EVENT_STATUS.has(status)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid event status');
      }
      try {
        const version = await repo.updateEventStatus(actor.userId, eventId, expectedVersion, status);
        return { id: eventId, status, version };
      } catch (error) {
        mapPhase5Error(error);
      }
    },

    async assignEventManager(actor: AuthenticatedAdmin, eventId: string, managerAdminId: string, active: boolean) {
      if (!hasPermission(actor.role, 'events:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      try {
        await repo.assignEventManager(actor.userId, eventId, managerAdminId, active);
        return { eventId, managerAdminId, active };
      } catch (error) {
        mapPhase5Error(error);
      }
    },

    async upsertEventVenue(
      actor: AuthenticatedAdmin,
      eventId: string,
      input: {
        id?: string; buildingId?: string; floorId: string; floorLevel: number;
        name: string; category?: string; description?: string | null;
        roomId?: string | null; nodeId?: string | null; x?: number | null; z?: number | null;
      },
    ) {
      if (!hasPermission(actor.role, 'events:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      const venueId = input.id?.trim() || `ven-${randomUUID().slice(0, 8)}`;
      try {
        await repo.upsertEventVenueWithNode({
          actorId: actor.userId,
          eventId,
          venueId,
          buildingId: input.buildingId ?? 'campus-building',
          floorId: input.floorId,
          floorLevel: input.floorLevel,
          name: input.name,
          category: input.category ?? 'stall',
          description: input.description ?? null,
          roomId: input.roomId ?? null,
          nodeId: input.nodeId ?? null,
          x: input.x ?? null,
          z: input.z ?? null,
        });
        return { id: venueId, eventId };
      } catch (error) {
        mapPhase5Error(error);
      }
    },

    async createEventEdge(
      actor: AuthenticatedAdmin,
      eventId: string,
      input: {
        id?: string; aKind: 'permanent' | 'event'; aId: string;
        bKind: 'permanent' | 'event'; bId: string; distanceM: number; viaJson?: unknown;
      },
    ) {
      if (!hasPermission(actor.role, 'events:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      const edgeId = input.id?.trim() || `eedge-${randomUUID().slice(0, 8)}`;
      try {
        await repo.createEventEdge({
          actorId: actor.userId,
          eventId,
          edgeId,
          aKind: input.aKind,
          aId: input.aId,
          bKind: input.bKind,
          bId: input.bId,
          distanceM: input.distanceM,
          viaJson: input.viaJson ?? null,
        });
        return { id: edgeId, eventId };
      } catch (error) {
        mapPhase5Error(error);
      }
    },

    listAdminConditions(actor: AuthenticatedAdmin) {
      if (!hasPermission(actor.role, 'conditions:write') && !hasPermission(actor.role, 'events:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      return repo.listAdminConditions();
    },

    async createTemporaryCondition(
      actor: AuthenticatedAdmin,
      input: {
        id?: string; eventId?: string | null; conditionType: string;
        roomId?: string | null; edgeId?: string | null; nodeId?: string | null; coreId?: string | null;
        eventNodeId?: string | null; eventEdgeId?: string | null;
        title: string; reason?: string | null; effectiveStart: string; effectiveEnd: string;
      },
    ) {
      const neededPerm = input.eventId ? 'events:write' : 'conditions:write';
      if (!hasPermission(actor.role, neededPerm)) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      if (!VALID_COND_TYPES.has(input.conditionType)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid conditionType');
      }
      const id = input.id?.trim() || `cond-${randomUUID().slice(0, 8)}`;
      try {
        await repo.createTemporaryCondition({
          actorId: actor.userId,
          id,
          eventId: input.eventId ?? null,
          conditionType: input.conditionType,
          roomId: input.roomId ?? null,
          edgeId: input.edgeId ?? null,
          nodeId: input.nodeId ?? null,
          coreId: input.coreId ?? null,
          eventNodeId: input.eventNodeId ?? null,
          eventEdgeId: input.eventEdgeId ?? null,
          title: input.title,
          reason: input.reason ?? null,
          effectiveStart: input.effectiveStart,
          effectiveEnd: input.effectiveEnd,
        });
        return { id };
      } catch (error) {
        mapPhase5Error(error);
      }
    },

    async cancelTemporaryCondition(actor: AuthenticatedAdmin, id: string, expectedVersion: number) {
      if (!hasPermission(actor.role, 'conditions:write') && !hasPermission(actor.role, 'events:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      try {
        const version = await repo.cancelTemporaryCondition(actor.userId, id, expectedVersion);
        return { id, status: 'cancelled', version };
      } catch (error) {
        mapPhase5Error(error);
      }
    },

    listAdminAnnouncements(actor: AuthenticatedAdmin) {
      if (!hasPermission(actor.role, 'conditions:write') && !hasPermission(actor.role, 'events:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      return repo.listAdminAnnouncements();
    },

    async createAnnouncement(
      actor: AuthenticatedAdmin,
      input: {
        id?: string; title: string; body: string; severity?: string;
        floorLevel?: number | null; eventId?: string | null; effectiveStart: string; effectiveEnd: string;
      },
    ) {
      const neededPerm = input.eventId ? 'events:write' : 'conditions:write';
      if (!hasPermission(actor.role, neededPerm)) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      const severity = input.severity ?? 'info';
      if (!VALID_SEVERITIES.has(severity)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid severity');
      }
      const id = input.id?.trim() || `ann-${randomUUID().slice(0, 8)}`;
      try {
        await repo.createAnnouncement({
          actorId: actor.userId,
          id,
          title: input.title,
          body: input.body,
          severity,
          floorLevel: input.floorLevel ?? null,
          eventId: input.eventId ?? null,
          effectiveStart: input.effectiveStart,
          effectiveEnd: input.effectiveEnd,
        });
        return { id };
      } catch (error) {
        mapPhase5Error(error);
      }
    },

    async cancelAnnouncement(actor: AuthenticatedAdmin, id: string, expectedVersion: number) {
      if (!hasPermission(actor.role, 'conditions:write') && !hasPermission(actor.role, 'events:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      try {
        const version = await repo.cancelAnnouncement(actor.userId, id, expectedVersion);
        return { id, status: 'cancelled', version };
      } catch (error) {
        mapPhase5Error(error);
      }
    },
  };
}

export type Phase5Service = ReturnType<typeof createPhase5Service>;

export type OutboxSubscriber = (event: OutboxEventRow) => void;

export function createOutboxTailer(options: {
  repo: Phase5Repository;
  connectionString?: string;
  pollIntervalMs?: number;
}) {
  const pollMs = options.pollIntervalMs ?? 1000;
  const subscribers = new Set<OutboxSubscriber>();
  let lastSeenId = 0n;
  let initialized = false;
  let inFlightPump: Promise<void> | null = null;
  let repump = false;
  let closed = false;
  let listenClient: Client | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function pump(): Promise<void> {
    if (closed) return;
    if (inFlightPump) {
      repump = true;
      return inFlightPump;
    }
    inFlightPump = (async () => {
      try {
        do {
          repump = false;
          if (!initialized) {
            const state = await options.repo.readOutboxState();
            lastSeenId = state.lastEventId;
            initialized = true;
            continue;
          }
          while (!closed) {
            const rows = await options.repo.readOutboxEventsAfter(lastSeenId, 100);
            if (rows.length === 0) break;
            for (const row of rows) {
              lastSeenId = BigInt(row.id);
              for (const sub of subscribers) {
                try {
                  sub(row);
                } catch {
                  // Subscriber write error handled by SSE connection close
                }
              }
            }
          }
        } while (repump && !closed);
      } catch {
        // Transient DB errors will retry on next poll
      } finally {
        inFlightPump = null;
      }
    })();
    return inFlightPump;
  }

  async function start() {
    await pump();
    if (closed) return;
    if (options.connectionString) {
      try {
        const client = new Client({ connectionString: options.connectionString });
        listenClient = client;
        client.on('notification', (msg) => {
          if (msg.channel === 'quasar_outbox') void pump();
        });
        client.on('error', () => {
          // Fallback poll continues to guarantee delivery
        });
        await client.connect();
        await client.query('LISTEN quasar_outbox');
      } catch {
        // Fallback poll handles delivery even if LISTEN fails
      }
    }
    timer = setInterval(() => void pump(), pollMs);
    timer.unref();
  }

  return {
    start,
    pump,
    subscribe(fn: OutboxSubscriber) {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
    async replaySince(cursor: string | undefined): Promise<
      | { mode: 'live'; lastEventId: string }
      | { mode: 'events'; events: OutboxEventRow[] }
      | { mode: 'reset'; revisions: Record<string, number>; lastEventId: string }
    > {
      const state = await options.repo.readOutboxState();
      if (!cursor) {
        return { mode: 'live', lastEventId: state.lastEventId.toString() };
      }
      if (!/^\d+$/.test(cursor)) {
        const revisions = await options.repo.readDomainRevisions();
        return { mode: 'reset', revisions, lastEventId: state.lastEventId.toString() };
      }
      const parsed = BigInt(cursor);
      if (parsed < state.firstRetainedId - 1n || parsed > state.lastEventId) {
        const revisions = await options.repo.readDomainRevisions();
        return { mode: 'reset', revisions, lastEventId: state.lastEventId.toString() };
      }
      const events = await options.repo.readOutboxEventsAfter(parsed, 100);
      return { mode: 'events', events };
    },
    async close() {
      closed = true;
      if (timer) clearInterval(timer);
      if (listenClient) {
        try {
          await listenClient.end();
        } catch {
          // ignore close error
        }
      }
      subscribers.clear();
    },
  };
}

export type OutboxTailer = ReturnType<typeof createOutboxTailer>;

export function createLifecycleWorker(options: { repo: Phase5Repository; intervalMs?: number }) {
  const intervalMs = options.intervalMs ?? 1000;
  let running = false;
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;

  async function tick() {
    if (running || stopped) return 0;
    running = true;
    try {
      return await options.repo.runLifecycleTick(100);
    } catch {
      return 0;
    } finally {
      running = false;
    }
  }

  return {
    tick,
    start() {
      if (timer || stopped) return;
      timer = setInterval(() => void tick(), intervalMs);
      timer.unref();
    },
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
    },
  };
}
