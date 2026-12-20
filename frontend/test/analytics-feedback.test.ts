import test from 'node:test';
import assert from 'node:assert/strict';
import { trackAnalyticsEvent } from '../src/data/campusApi';

test('analytics network failure does not interrupt the calling journey', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    await assert.doesNotReject(trackAnalyticsEvent({ eventName: 'route_computed' }, true));
  } finally {
    globalThis.fetch = original;
  }
});
