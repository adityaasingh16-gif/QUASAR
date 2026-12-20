import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app';
import type { CampusService } from '../src/services/campus';
import { createPhase67Service } from '../src/services/phase6-7';
import type { Phase67Repository, QrIdentityRow, VisitorProfileRow } from '../src/db/phase6-7-pg';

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
  navigationGraph: async () => ({ nodes: [], edges: [] }),
  routeSnapshot: async () => ({ graph: { nodes: [], edges: [] }, rooms: [] }),
  unlocated: async () => [],
} as unknown as CampusService;

test('Phase 6 & 7: QR resolve, visitor profiles, research observations, usability tests & allowlisted analytics', async () => {
  const qrs: QrIdentityRow[] = [
    {
      id: 'qr-main',
      code: 'MAIN-ENTRANCE',
      label: 'Main Campus Entrance',
      target_type: 'entrance',
      room_id: null,
      entrance_node_id: 'ent@0',
      event_venue_id: null,
      custom_path: null,
      is_active: true,
    },
  ];
  const profiles: VisitorProfileRow[] = [
    {
      id: 'vp-fresher',
      slug: 'fresher',
      title: 'Fresher & Orientation',
      subtitle: 'First-week guide',
      recommended_entry_node_id: 'ent@0',
      accessible_default: false,
      checklist_json: ['Visit 012 Administration'],
      highlights_json: ['F0-012'],
      sort_order: 1,
    },
  ];
  const observations: unknown[] = [];
  const usability: unknown[] = [];
  const analytics: Array<{ event_name: string }> = [];

  const repo: Phase67Repository = {
    resolveQr: async (code) => ({
      qr: qrs.find(q => q.code === code.toUpperCase()) ?? null,
      aliasRoomId: code === 'room-admin' ? 'F0-012' : null,
      directRoomId: null,
    }),
    listQrIdentities: async () => qrs,
    upsertQrIdentity: async (inp) => inp.id,
    listVisitorProfiles: async () => profiles,
    recordResearchObservation: async (inp) => { observations.push(inp); return 'obs-1'; },
    recordUsabilityTestSession: async (inp) => { usability.push(inp); return 'usb-1'; },
    recordAnalyticsEvent: async (inp) => { analytics.push({ event_name: inp.eventName }); return '1'; },
    getAnalyticsSummary: async () => ({
      totalEvents: analytics.length,
      byEventName: [],
      researchObservationsCount: observations.length,
      usabilityTestsCount: usability.length,
      usabilityPassRate: 100,
    }),
  };

  const app = createApp(stubCampusService, undefined, undefined, { service: createPhase67Service(repo) });
  const server = app.listen(0);
  await new Promise<void>(r => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}/api/v1`;

  try {
    const qrRes = await fetch(`${base}/qr/resolve/MAIN-ENTRANCE`);
    assert.equal(qrRes.status, 200);
    const qrJson = await qrRes.json() as { targetType: string; entranceNodeId: string; deepLink: string };
    assert.equal(qrJson.targetType, 'entrance');
    assert.equal(qrJson.entranceNodeId, 'ent@0');
    assert.ok(qrJson.deepLink.includes('ent%400'));

    const aliasRes = await fetch(`${base}/qr/resolve/room-admin`);
    assert.equal(aliasRes.status, 200);
    const aliasJson = await aliasRes.json() as { roomId: string };
    assert.equal(aliasJson.roomId, 'F0-012');

    const profRes = await fetch(`${base}/visitors/profiles`);
    assert.equal(profRes.status, 200);
    const profJson = await profRes.json() as { items: VisitorProfileRow[] };
    assert.equal(profJson.items.length, 1);

    const obsRes = await fetch(`${base}/research/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participantType: 'fresher', scenario: 'Find Workshop', outcome: 'completed', durationSeconds: 45, notes: 'Clear turns', floorLevel: 0 }),
    });
    assert.equal(obsRes.status, 201);

    const usabRes = await fetch(`${base}/research/usability-tests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personaSlug: 'fresher', taskName: 'Route 012 to 001', success: true, susScore: 85 }),
    });
    assert.equal(usabRes.status, 201);

    const anOk = await fetch(`${base}/analytics/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventName: 'route_computed', floorLevel: 0, targetType: 'room', accessible: false }),
    });
    assert.equal(anOk.status, 202);

    const anBad = await fetch(`${base}/analytics/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventName: 'pii_scrape' }),
    });
    assert.equal(anBad.status, 400);
  } finally {
    server.close();
  }
});
