import test from 'node:test';
import assert from 'node:assert/strict';
import { watchRouteRevision, type RouteResult } from '../src/data/routeApi';

test('route watcher reacts to relevant stream events and releases its subscription', () => {
  class TestStream extends EventTarget {
    static latest: TestStream;
    closed = false;
    constructor(public url: string) { super(); TestStream.latest = this; }
    close() { this.closed = true; }
  }
  const previous = Object.fromEntries(['window', 'document', 'EventSource'].map(key =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const windowStub = Object.assign(new EventTarget(), { setInterval: () => 1, clearInterval: () => {} });
  const documentStub = Object.assign(new EventTarget(), { hidden: false });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: windowStub });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: documentStub });
  Object.defineProperty(globalThis, 'EventSource', { configurable: true, value: TestStream });
  try {
    let changes = 0;
    const stop = watchRouteRevision({ revisions: { navigation: 'v1', conditions: null, events: null } } as RouteResult,
      () => { changes++; }, true);
    const stream = TestStream.latest;
    assert.equal(stream.url, '/api/v1/events/stream');
    const emit = (domain: string) => stream.dispatchEvent(new MessageEvent('outbox', { data: JSON.stringify({ domain }) }));
    emit('unrelated');
    assert.equal(changes, 0);
    emit('conditions');
    assert.equal(changes, 1);
    stop();
    assert.equal(stream.closed, true);
  } finally {
    for (const key of ['window', 'document', 'EventSource']) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]!);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
