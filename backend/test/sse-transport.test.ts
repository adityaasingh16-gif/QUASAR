import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createApp, type Phase5Options } from '../src/app';
import type { CampusService } from '../src/services/campus';

test('SSE transport delivers an isolated test event to a connected client', async () => {
  let publish: ((event: unknown) => void) | undefined;
  let subscribed!: () => void;
  const ready = new Promise<void>(resolve => { subscribed = resolve; });
  const tailer = {
    replaySince: async () => ({ mode: 'live', lastEventId: '0' }),
    subscribe: (listener: (event: unknown) => void) => {
      publish = listener; subscribed();
      return () => { publish = undefined; };
    },
  };
  const options = { service: {}, outboxTailer: tailer } as unknown as Phase5Options;
  const server = createApp({} as CampusService, undefined, options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const port = (server.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/events/stream`, { signal: controller.signal });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/);
    await ready;
    publish?.({ id: '1', domain: 'conditions', payload: { test: true } });
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let frames = '';
    while (!frames.includes('event: outbox')) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false);
      frames += decoder.decode(chunk.value, { stream: true });
    }
    assert.match(frames, /id: 1\nevent: outbox\ndata: .*"conditions"/);
    await reader.cancel();
  } finally {
    clearTimeout(timeout);
    controller.abort();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
