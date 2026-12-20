import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app';
import { createBoundedRateLimiter } from '../src/security/rate-limit';
import { createAuthService, LOGIN_RATE_LIMIT_MAX } from '../src/services/auth';
import type { CampusService } from '../src/services/campus';
import { createPhase67Service } from '../src/services/phase6-7';
import type { Phase67Repository } from '../src/db/phase6-7-pg';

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

const stubPhase67Repo: Phase67Repository = {
  resolveQr: async () => ({ qr: null, aliasRoomId: null, directRoomId: null }),
  listQrIdentities: async () => [],
  upsertQrIdentity: async (inp) => inp.id,
  listVisitorProfiles: async () => [],
  recordResearchObservation: async () => 'obs-1',
  recordUsabilityTestSession: async () => 'usb-1',
  recordAnalyticsEvent: async () => '1',
  getAnalyticsSummary: async () => ({
    totalEvents: 0,
    byEventName: [],
    researchObservationsCount: 0,
    usabilityTestsCount: 0,
    usabilityPassRate: null,
  }),
};

test('M-02: BoundedRateLimiter prunes expired buckets, enforces maxEntries, and preserves active buckets', () => {
  let nowMs = 1_000_000;
  const limiter = createBoundedRateLimiter({
    maxAttempts: 2,
    windowMs: 60_000,
    maxEntries: 3,
    now: () => nowMs,
  });

  // Fill 3 slots with distinct keys
  assert.equal(limiter.consume('ip:1.1.1.1'), true);
  assert.equal(limiter.consume('ip:1.1.1.1'), true);
  assert.equal(limiter.consume('ip:1.1.1.1'), false); // active blocked bucket
  assert.equal(limiter.consume('ip:2.2.2.2'), true);
  assert.equal(limiter.consume('ip:3.3.3.3'), true);
  assert.equal(limiter.size(), 3);

  // While all 3 buckets are active, a 4th key fails closed without evicting ip:1.1.1.1
  assert.equal(limiter.consume('ip:4.4.4.4'), false);
  assert.equal(limiter.size(), 3);
  assert.equal(limiter.consume('ip:1.1.1.1'), false); // active limit preserved

  // After window expires, expired buckets are pruned so a new key succeeds within maxEntries
  nowMs += 60_001;
  assert.equal(limiter.consume('ip:4.4.4.4'), true);
  assert.equal(limiter.size(), 1);
});

test('M-02: Independent client buckets do not interfere with one another', () => {
  const limiter = createBoundedRateLimiter({ maxAttempts: 2, windowMs: 60_000, maxEntries: 10 });
  assert.equal(limiter.consume('pub:10.0.0.1'), true);
  assert.equal(limiter.consume('pub:10.0.0.1'), true);
  assert.equal(limiter.consume('pub:10.0.0.1'), false);
  // Independent client IP remains allowed
  assert.equal(limiter.consume('pub:10.0.0.2'), true);
});

test('M-02: AuthService preserves active login rate-limit bucket when cap is reached', async () => {
  let now = new Date('2026-12-20T12:00:00Z');
  const auth = createAuthService(
    {
      lookupLoginByEmail: async () => null,
      recordLoginFailure: async () => undefined,
      createSession: async () => 's1',
      findSessionByTokenHash: async () => null,
      touchSession: async () => undefined,
      revokeSession: async () => undefined,
    },
    { currentKeyId: 'k1', keys: { k1: '0123456789abcdef0123456789abcdef0123456789abcdef' } },
    { now: () => now, maxRateLimitBuckets: 4 },
  );

  // Exhaust attempts for target user/IP (occupies 2 buckets: ip:victim and email:victim@vppcoe.local)
  for (let i = 0; i < LOGIN_RATE_LIMIT_MAX; i++) {
    await assert.rejects(() => auth.login('victim@vppcoe.local', 'WrongPassword1234!'), /Invalid credentials/);
  }
  await assert.rejects(() => auth.login('victim@vppcoe.local', 'WrongPassword1234!'), /Too many login attempts/);

  // Advance past window -> expired buckets clean up cleanly
  now = new Date(now.getTime() + 16 * 60 * 1000);
  await assert.rejects(() => auth.login('other@vppcoe.local', 'WrongPassword1234!'), /Invalid credentials/);
});

test('M-01: Public write endpoints allow normal traffic, return 429 when exceeded, and ignore spoofed X-Forwarded-For', async () => {
  const app = createApp(stubCampusService, undefined, undefined, {
    service: createPhase67Service(stubPhase67Repo),
    publicWriteRateLimit: { maxAttempts: 3, windowMs: 60_000, maxEntries: 100 },
  });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}/api/v1`;

  try {
    const r1 = await fetch(`${base}/analytics/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventName: 'route_computed' }),
    });
    assert.equal(r1.status, 202);

    const r2 = await fetch(`${base}/research/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participantType: 'visitor', scenario: 'test', outcome: 'completed', notes: 'ok' }),
    });
    assert.equal(r2.status, 201);

    const r3 = await fetch(`${base}/research/usability-tests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personaSlug: 'visitor', taskName: 'test', success: true }),
    });
    assert.equal(r3.status, 201);

    // 4th request from same socket IP—even with spoofed X-Forwarded-For—must return 429 RATE_LIMITED
    const r4 = await fetch(`${base}/analytics/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.99' },
      body: JSON.stringify({ eventName: 'route_computed' }),
    });
    assert.equal(r4.status, 429);
    const errBody = (await r4.json()) as { error: { code: string; message: string; correlationId: string; details: unknown[] } };
    assert.equal(errBody.error.code, 'RATE_LIMITED');
    assert.ok(errBody.error.correlationId);
    assert.deepEqual(errBody.error.details, []);
  } finally {
    server.close();
  }
});
