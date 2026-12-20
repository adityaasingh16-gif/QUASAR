import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app';
import { createPhase67Service } from '../src/services/phase6-7';
import type { CampusService } from '../src/services/campus';
import type { Phase67Repository } from '../src/db/phase6-7-pg';

test('analytics accepts a supported event and rejects an unknown event without recording it', async () => {
  const recorded: unknown[] = [];
  const repo = { recordAnalyticsEvent: async (event: unknown) => { recorded.push(event); return 'test-event'; } };
  const service = createPhase67Service(repo as unknown as Phase67Repository);
  const server = createApp({} as CampusService, undefined, undefined, { service }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/analytics/events`;
    const post = (eventName: string) => fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventName }),
    });
    const valid = await post('search_executed');
    assert.equal(valid.status, 202);
    assert.deepEqual(await valid.json(), { id: 'test-event' });
    const invalid = await post('synthetic_unknown_event');
    assert.equal(invalid.status, 400);
    assert.equal(recorded.length, 1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
