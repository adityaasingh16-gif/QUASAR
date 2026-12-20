import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app';
import type { CampusService } from '../src/services/campus';
import { createAuthService } from '../src/services/auth';
import { createAdminService } from '../src/services/admin';
import { createLifecycleWorker, createOutboxTailer, createPhase5Service } from '../src/services/events-conditions';
import type { OutboxEventRow, Phase5Repository } from '../src/db/phase5-pg';
import { hashPassword } from '../src/security/password';

const TEST_KEY_RING = {
  currentKeyId: 'k1',
  keys: { k1: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' },
};

const baseGraph = {
  nodes: [
    { id: 'n-start', floor: 0, x: 0, z: 0, kind: 'entrance', ref: null },
    { id: 'n-mid', floor: 0, x: 10, z: 0, kind: 'corridor', ref: null },
    { id: 'n-lift', floor: 0, x: 10, z: 5, kind: 'lift', ref: 'core-lift-1' },
    { id: 'n-room', floor: 0, x: 20, z: 0, kind: 'destination', ref: 'room-001' },
  ],
  edges: [
    { id: 'e1', a: 'n-start', b: 'n-mid', kind: 'corridor', m: 10, accessible: true },
    { id: 'e2', a: 'n-mid', b: 'n-room', kind: 'door', m: 10, accessible: true },
    { id: 'e3', a: 'n-mid', b: 'n-lift', kind: 'door', m: 5, accessible: true },
  ],
};

const stubCampusService = {
  health: async () => undefined,
  overview: async () => ({ campus: null, buildings: [], floors: [] }),
  mapBundle: async () => ({}),
  floors: async () => [],
  buildings: async () => [],
  building: async () => null,
  floorGeometry: async () => null,
  rooms: async () => ({ items: [], total: 0, page: 1, limit: 50 }),
  roomFacets: async () => ({ categories: [], wings: [], statuses: [], floors: [] }),
  room: async () => null,
  navigationGraph: async () => baseGraph,
  routeSnapshot: async () => ({
    graph: baseGraph,
    rooms: [{ id: 'room-001', room_no: '001', name: 'Workshop' }],
  }),
  unlocated: async () => [],
} as unknown as CampusService;

function createInMemoryPhase5Repo() {
  const events: Array<{
    id: string; title: string; description: string | null; created_by: string; owner_admin_id: string;
    status: string; starts_at: Date; ends_at: Date; version: number;
  }> = [];
  const venues: Array<{
    id: string; event_id: string; building_id: string; floor_id: string; floor_level: number;
    name: string; category: string; description: string | null; room_id: string | null; event_node_id: string | null;
  }> = [];
  const eventNodes: Array<{ id: string; event_id: string; floor_level: number; x: number; z: number; kind: string; venue_id: string | null }> = [];
  const eventEdges: Array<{ id: string; event_id: string; a_id: string; b_id: string; distance_m: number; via_json: unknown }> = [];
  const conditions: Array<{
    id: string; event_id: string | null; condition_type: string; room_id: string | null; edge_id: string | null;
    node_id: string | null; node_kind: string | null; core_id: string | null; core_kind: string | null;
    event_node_id: string | null; event_edge_id: string | null; title: string; reason: string | null;
    status: string; effective_start: Date; effective_end: Date; created_by: string; version: number;
  }> = [];
  const announcements: Array<{
    id: string; title: string; body: string; severity: string; floor_level: number | null;
    event_id: string | null; status: string; effective_start: Date; effective_end: Date; created_by: string; version: number;
  }> = [];
  const outbox: OutboxEventRow[] = [];
  let firstRetainedId = 1n;

  const repo: Phase5Repository = {
    listEvents: async () => events,
    getEventDetail: async (eventId) => {
      const event = events.find(e => e.id === eventId);
      if (!event) return null;
      return {
        event,
        venues: venues.filter(v => v.event_id === eventId),
        nodes: eventNodes.filter(n => n.event_id === eventId),
        edges: eventEdges.filter(e => e.event_id === eventId),
      };
    },
    listActiveConditions: async (eventId) => conditions.filter(c =>
      c.status === 'active' && (!c.event_id || c.event_id === eventId),
    ),
    listAdminConditions: async () => conditions,
    listActiveAnnouncements: async () => announcements.filter(a => a.status === 'active'),
    listAdminAnnouncements: async () => announcements,
    getRouteOverlay: async (eventId) => {
      const active = conditions.filter(c => c.status === 'active' && (!c.event_id || c.event_id === eventId));
      const ev = eventId ? events.find(e => e.id === eventId && e.status === 'active') : undefined;
      return {
        conditionsRevision: 2,
        eventsRevision: 2,
        appliedConditions: active.map(c => ({
          id: c.id, conditionType: c.condition_type, title: c.title,
          roomId: c.room_id, edgeId: c.edge_id, nodeId: c.node_id, coreId: c.core_id,
          eventNodeId: c.event_node_id, eventEdgeId: c.event_edge_id,
        })),
        eventGraph: ev ? {
          eventId: ev.id,
          venues: venues.filter(v => v.event_id === ev.id).map(v => ({
            id: v.id, name: v.name, roomId: v.room_id, eventNodeId: v.event_node_id,
          })),
          nodes: eventNodes.filter(n => n.event_id === ev.id).map(n => ({
            id: n.id, floor: n.floor_level, x: n.x, z: n.z, kind: n.kind, ref: n.venue_id,
          })),
          edges: eventEdges.filter(e => e.event_id === ev.id).map(e => ({
            id: e.id, a: e.a_id, b: e.b_id, kind: 'corridor', m: e.distance_m, accessible: true,
          })),
        } : null,
      };
    },
    createEvent: async (input) => {
      events.push({
        id: input.id, title: input.title, description: input.description,
        created_by: input.actorId, owner_admin_id: input.ownerAdminId ?? input.actorId,
        status: 'active', starts_at: new Date(input.startsAt), ends_at: new Date(input.endsAt), version: 1,
      });
      return input.id;
    },
    updateEventStatus: async (_actor, eventId, expectedVersion, status) => {
      const e = events.find(x => x.id === eventId && x.version === expectedVersion);
      if (!e) throw Object.assign(new Error('stale'), { code: '40001' });
      e.status = status;
      e.version += 1;
      return e.version;
    },
    assignEventManager: async () => undefined,
    upsertEventVenueWithNode: async (input) => {
      venues.push({
        id: input.venueId, event_id: input.eventId, building_id: input.buildingId,
        floor_id: input.floorId, floor_level: input.floorLevel, name: input.name,
        category: input.category, description: input.description, room_id: input.roomId, event_node_id: input.nodeId,
      });
      if (input.nodeId) {
        eventNodes.push({
          id: input.nodeId, event_id: input.eventId, floor_level: input.floorLevel,
          x: input.x ?? 0, z: input.z ?? 0, kind: 'event_venue', venue_id: input.venueId,
        });
      }
      return input.venueId;
    },
    createEventEdge: async (input) => {
      eventEdges.push({
        id: input.edgeId, event_id: input.eventId, a_id: input.aId, b_id: input.bId,
        distance_m: input.distanceM, via_json: input.viaJson,
      });
      return input.edgeId;
    },
    createTemporaryCondition: async (input) => {
      conditions.push({
        id: input.id, event_id: input.eventId, condition_type: input.conditionType,
        room_id: input.roomId, edge_id: input.edgeId, node_id: input.nodeId, node_kind: null,
        core_id: input.coreId, core_kind: null, event_node_id: input.eventNodeId, event_edge_id: input.eventEdgeId,
        title: input.title, reason: input.reason, status: 'active',
        effective_start: new Date(input.effectiveStart), effective_end: new Date(input.effectiveEnd),
        created_by: input.actorId, version: 1,
      });
      return input.id;
    },
    cancelTemporaryCondition: async (_actor, id, expectedVersion) => {
      const c = conditions.find(x => x.id === id && x.version === expectedVersion);
      if (!c) throw Object.assign(new Error('stale'), { code: '40001' });
      c.status = 'cancelled';
      c.version += 1;
      return c.version;
    },
    createAnnouncement: async (input) => {
      announcements.push({
        id: input.id, title: input.title, body: input.body, severity: input.severity,
        floor_level: input.floorLevel, event_id: input.eventId, status: 'active',
        effective_start: new Date(input.effectiveStart), effective_end: new Date(input.effectiveEnd),
        created_by: input.actorId, version: 1,
      });
      return input.id;
    },
    cancelAnnouncement: async (_actor, id, expectedVersion) => {
      const a = announcements.find(x => x.id === id && x.version === expectedVersion);
      if (!a) throw Object.assign(new Error('stale'), { code: '40001' });
      a.status = 'cancelled';
      a.version += 1;
      return a.version;
    },
    runLifecycleTick: async () => 1,
    readOutboxState: async () => ({
      lastEventId: BigInt(outbox.length ? outbox[outbox.length - 1].id : 0),
      firstRetainedId,
    }),
    readOutboxEventsAfter: async (lastId, limit = 100) =>
      outbox.filter(e => BigInt(e.id) > lastId).slice(0, limit),
    readDomainRevisions: async () => ({ events: 2, conditions: 2, announcements: 1 }),
  };

  return {
    repo,
    pushOutbox: (ev: OutboxEventRow) => outbox.push(ev),
    setFirstRetained: (id: bigint) => { firstRetainedId = id; },
  };
}

test('Phase 5: active temporary condition blocks route and event_venue routes over merged event graph', async () => {
  const { repo } = createInMemoryPhase5Repo();
  const pwHash = await hashPassword('Phase5!Test#Pass');
  const sessions = new Map<string, {
    id: string; user_id: string; token_key_id: string; token_hmac_sha256: string; csrf_hmac_sha256: string;
    idle_expires_at: Date; expires_at: Date; revoked_at: Date | null;
    role: 'super_admin'; email: string; display_name: string; is_active: boolean;
  }>();

  const auth = createAuthService({
    lookupLoginByEmail: async (email) => email === 'admin@vppcoe.local' ? {
      id: 'u1', email, display_name: 'Admin', password_hash: pwHash, role: 'super_admin',
      is_active: true, failed_login_count: 0, locked_until: null,
    } : null,
    recordLoginFailure: async () => undefined,
    createSession: async (inp) => {
      const id = 'sess-1';
      sessions.set(`${inp.keyId}:${inp.tokenHmac}`, {
        id, user_id: inp.userId, token_key_id: inp.keyId, token_hmac_sha256: inp.tokenHmac,
        csrf_hmac_sha256: inp.csrfHmac,
        idle_expires_at: new Date(Date.now() + 1800_000),
        expires_at: new Date(Date.now() + 28800_000),
        revoked_at: null, role: 'super_admin', email: 'admin@vppcoe.local', display_name: 'Admin', is_active: true,
      });
      return id;
    },
    findSessionByTokenHash: async (k, h) => sessions.get(`${k}:${h}`) ?? null,
    touchSession: async () => undefined,
    revokeSession: async () => undefined,
  }, TEST_KEY_RING);

  const admin = createAdminService({
    setRoomAvailability: async () => 1,
    updateRoomMetadata: async () => 1,
    listAuditLogs: async () => ({ items: [], total: 0, page: 1, limit: 50 }),
    listRevisions: async () => [],
    listAdminUsers: async () => [],
    updateAdminUserAccess: async () => 1,
    listFloorAssets: async () => ({ variants: [], reviews: [], selections: [] }),
    recordFloorAssetReview: async () => 'r1',
  });

  const p5 = createPhase5Service(repo);
  const app = createApp(
    stubCampusService,
    { auth, admin, allowedOrigins: ['http://localhost:5173'], secureCookies: false },
    { service: p5 },
  );

  const server = app.listen(0);
  await new Promise<void>(r => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}/api/v1`;

  try {
    const loginRes = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ email: 'admin@vppcoe.local', password: 'Phase5!Test#Pass' }),
    });
    assert.equal(loginRes.status, 200);
    const cookies = loginRes.headers.getSetCookie();
    const activeCookies = cookies.filter(c => !c.includes('Max-Age=0'));
    const cookieHeader = activeCookies.map(c => c.split(';')[0]).join('; ');
    const csrfPair = activeCookies.find(c => !c.toLowerCase().includes('httponly'))!.split(';')[0];
    const csrf = csrfPair.slice(csrfPair.indexOf('=') + 1);
    const authHeaders = { 'Content-Type': 'application/json', Cookie: cookieHeader, 'X-CSRF-Token': csrf, Origin: 'http://localhost:5173' };

    // Create event + venue + edge
    const evRes = await fetch(`${base}/admin/events`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ id: 'quasar-fest', title: 'Quasar Tech Fest', startsAt: '2026-12-01T00:00:00Z', endsAt: '2026-12-30T00:00:00Z' }),
    });
    assert.equal(evRes.status, 201);

    const venRes = await fetch(`${base}/admin/events/quasar-fest/venues`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ id: 'stall-1', floorId: 'f0', floorLevel: 0, name: 'Robotics Stall', nodeId: 'evn-1', x: 15, z: 0 }),
    });
    assert.equal(venRes.status, 201);

    const edgeRes = await fetch(`${base}/admin/events/quasar-fest/edges`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ id: 'ee-1', aKind: 'permanent', aId: 'n-mid', bKind: 'event', bId: 'evn-1', distanceM: 5 }),
    });
    assert.equal(edgeRes.status, 201);

    // Route to event venue succeeds (10 + 5 = 15 m)
    const evRouteRes = await fetch(`${base}/routes/compute`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromNodeId: 'n-start', toTargetId: 'stall-1', accessible: false, targetType: 'event_venue', eventId: 'quasar-fest' }),
    });
    assert.equal(evRouteRes.status, 200);
    const evRoute = await evRouteRes.json() as { metres: number; revisions: { conditions: number; events: number } };
    assert.equal(evRoute.metres, 15);
    assert.equal(evRoute.revisions.events, 2);

    // Close room-001 -> routing to room-001 returns 422 DESTINATION_UNAVAILABLE
    const condRes = await fetch(`${base}/admin/conditions`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({
        id: 'cond-1', conditionType: 'closure', roomId: 'room-001', title: 'Workshop Closed',
        effectiveStart: '2026-12-01T00:00:00Z', effectiveEnd: '2026-12-30T00:00:00Z',
      }),
    });
    assert.equal(condRes.status, 201);

    const blockedRes = await fetch(`${base}/routes/compute`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromNodeId: 'n-start', toTargetId: 'room-001', accessible: false }),
    });
    assert.equal(blockedRes.status, 422);
    const blockedBody = await blockedRes.json() as { error: { code: string } };
    assert.equal(blockedBody.error.code, 'DESTINATION_UNAVAILABLE');

    // Cancel condition -> route to room-001 succeeds again (20 m)
    const cancelRes = await fetch(`${base}/admin/conditions/cond-1/cancel`, {
      method: 'PATCH', headers: { ...authHeaders, 'If-Match': '"1"' },
    });
    assert.equal(cancelRes.status, 200);

    const okRes = await fetch(`${base}/routes/compute`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromNodeId: 'n-start', toTargetId: 'room-001', accessible: false }),
    });
    assert.equal(okRes.status, 200);
    const okRoute = await okRes.json() as { metres: number };
    assert.equal(okRoute.metres, 20);
  } finally {
    server.close();
  }
});

test('Phase 5: OutboxTailer replay, reset on gap, subscriber delivery, and LifecycleWorker tick', async () => {
  const { repo, pushOutbox, setFirstRetained } = createInMemoryPhase5Repo();
  const tailer = createOutboxTailer({ repo, pollIntervalMs: 60_000 });
  await tailer.start();

  const received: OutboxEventRow[] = [];
  const unsub = tailer.subscribe(ev => received.push(ev));

  pushOutbox({
    id: '1', domain: 'events', revision: '2', entity_type: 'event', entity_id: 'e1',
    action: 'created', payload: {}, created_at: new Date(),
  });
  pushOutbox({
    id: '2', domain: 'conditions', revision: '2', entity_type: 'temporary_condition', entity_id: 'c1',
    action: 'lifecycle_active', payload: {}, created_at: new Date(),
  });

  await tailer.pump();
  assert.equal(received.length, 2);
  assert.equal(received[1].id, '2');

  const replay = await tailer.replaySince('1');
  assert.equal(replay.mode, 'events');
  if (replay.mode === 'events') assert.equal(replay.events[0].id, '2');

  setFirstRetained(2n);
  const resetReplay = await tailer.replaySince('0');
  assert.equal(resetReplay.mode, 'reset');

  unsub();
  await tailer.close();

  const worker = createLifecycleWorker({ repo, intervalMs: 60_000 });
  assert.equal(await worker.tick(), 1);
  worker.stop();
});
