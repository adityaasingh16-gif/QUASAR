import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app';
import type { CampusService } from '../src/services/campus';

test('unexpected HTTP 500 logs sanitized diagnostics without exposing secrets to logs or client', async () => {
  const failingService = {
    health: async () => undefined,
    overview: async () => {
      throw new Error(
        'DB failure at postgresql://quasar_app_login:SuperSecretPass@localhost:5432/quasar_dev token=raw-session-tok-12345',
      );
    },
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

  const logged: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args.map((a) => String(a)).join(' '));
  };

  const app = createApp(failingService);
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/campus/overview?secret=query-param`, {
      headers: {
        Cookie: 'quasar_admin_session=cookie-secret-xyz',
        Authorization: 'Bearer auth-secret-xyz',
      },
    });
    assert.equal(res.status, 500);
    const body = (await res.json()) as { error: { code: string; message: string; correlationId: string } };
    assert.equal(body.error.code, 'INTERNAL_ERROR');
    assert.equal(body.error.message, 'Request could not be completed');
    assert.ok(body.error.correlationId);

    assert.equal(logged.length, 1);
    const entry = JSON.parse(logged[0]) as Record<string, unknown>;
    assert.equal(entry.event, 'http_internal_error');
    assert.equal(entry.method, 'GET');
    assert.equal(entry.path, '/api/v1/campus/overview');
    assert.equal(entry.errorName, 'Error');
    assert.equal(entry.correlationId, body.error.correlationId);
    assert.ok(typeof entry.timestamp === 'string');

    const serialized = logged[0];
    assert.ok(!serialized.includes('SuperSecretPass'));
    assert.ok(!serialized.includes('raw-session-tok-12345'));
    assert.ok(!serialized.includes('cookie-secret-xyz'));
    assert.ok(!serialized.includes('auth-secret-xyz'));
    assert.ok(!serialized.includes('query-param'));
    assert.ok(serialized.includes('[REDACTED_DB_URL]'));
  } finally {
    console.error = origError;
    server.close();
  }
});
