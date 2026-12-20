import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { computeRoute, RouteError, type Graph } from '../src/services/route-engine';
import { createApp } from '../src/app';
import type { CampusService } from '../src/services/campus';

const source = JSON.parse(await readFile(new URL('../../frontend/src/vppAtlas/campus.json', import.meta.url), 'utf8')) as
  Graph & { rooms: Array<{ id: string; no: string; name: string }> };
const rooms = source.rooms.map(r => ({ id: r.id, room_no: r.no, name: r.name }));
const route = (fromNodeId: string, toTargetId: string, accessible = false) =>
  computeRoute(source, rooms, { fromNodeId, toTargetId, accessible });

test('source benchmark preserves distance, graph path, expanded points and directions', () => {
  const result = route('F0-012@0', 'F0-001');
  assert.equal(Number(result.metres.toFixed(2)), 87.01);
  assert.equal(result.graphNodeIds.length, 29);
  assert.equal(result.nodes.length, 44);
  assert.equal(result.steps.length, 10);
  assert.equal(result.accessibilityStatus, 'traced_unverified');
  assert.deepEqual(result.floorsTraversed, [0]);
  assert.equal(result.routeId, route('F0-012@0', 'F0-001').routeId);
  assert.equal(result.revisions.conditions, null);
});

test('reverse traversal reverses the same physical geometry', () => {
  const forward = route('F0-012@0', 'F0-001');
  const reverse = route('F0-001@0', 'F0-012');
  const coordinates = (nodes: typeof forward.nodes) => nodes.map(n => [n.floor, n.x, n.z]);
  assert.deepEqual(coordinates(reverse.nodes), coordinates(forward.nodes).reverse());
  assert.equal(Number(reverse.metres.toFixed(2)), 87.01);
});

test('unknown and disconnected destinations fail without producing a route', () => {
  assert.throws(() => route('missing', 'F0-001'), (e: unknown) => e instanceof RouteError && e.status === 404);
  const graph: Graph = {
    nodes: [
      { id: 'a', floor: 0, x: 0, z: 0, kind: 'corridor', ref: null },
      { id: 'b', floor: 1, x: 1, z: 0, kind: 'destination', ref: 'room' },
    ], edges: [],
  };
  assert.throws(() => computeRoute(graph, [], { fromNodeId: 'a', toTargetId: 'room', accessible: false }),
    (e: unknown) => e instanceof RouteError && e.status === 422);
});

test('step-free routing excludes stair edges and preserves lift transitions', () => {
  const graph: Graph = {
    nodes: [
      { id: 'a', floor: 0, x: 0, z: 0, kind: 'stair', ref: 'S1' },
      { id: 'b', floor: 1, x: 0, z: 0, kind: 'stair', ref: 'S1' },
      { id: 'c', floor: 1, x: 1, z: 0, kind: 'destination', ref: 'room' },
    ],
    edges: [
      { a: 'a', b: 'b', kind: 'stair', m: 4, accessible: true },
      { a: 'b', b: 'c', kind: 'door', m: 1, accessible: true },
    ],
  };
  const request = { fromNodeId: 'a', toTargetId: 'room', accessible: false };
  assert.deepEqual(computeRoute(graph, [], request).floorsTraversed, [0, 1]);
  assert.throws(() => computeRoute(graph, [], { ...request, accessible: true }),
    (e: unknown) => e instanceof RouteError && e.status === 422);
  graph.nodes[0].kind = graph.nodes[1].kind = 'lift';
  graph.edges[0].kind = 'lift';
  const result = computeRoute(graph, [], { ...request, accessible: true });
  assert.equal(result.accessibilityStatus, 'traced_unverified');
  assert.ok(result.steps.some(s => s.text.includes('lift')));
});

test('route HTTP contract and graph validators share the same content version', async () => {
  const service = {
    routeSnapshot: async () => ({ graph: { nodes: source.nodes, edges: source.edges }, rooms }),
    navigationGraph: async () => ({ nodes: source.nodes, edges: source.edges }),
  } as unknown as CampusService;
  const server = createApp(service).listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/v1';
  const post = (body: unknown) => fetch(base + '/routes/compute', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const response = await post({ fromNodeId: 'F0-012@0', toTargetId: 'F0-001', accessible: false });
    assert.equal(response.status, 200);
    const result = await response.json() as ReturnType<typeof computeRoute>;
    const graph = await fetch(base + '/navigation/graph');
    const tag = graph.headers.get('etag');
    assert.equal(tag, `W/"navigation-${result.revisions.navigation}"`);
    assert.equal(graph.headers.get('x-campus-revision'), `navigation-${result.revisions.navigation}`);
    const unchanged = await fetch(base + '/navigation/graph', { headers: { 'If-None-Match': tag! } });
    assert.equal(unchanged.status, 304);
    assert.equal((await post({ fromNodeId: 'missing', toTargetId: 'F0-001', accessible: false })).status, 404);
    assert.equal((await post({ fromNodeId: 'F0-012@0', toTargetId: 'F0-001' })).status, 400);
    assert.equal((await post({ fromNodeId: 'F0-012@0', toTargetId: 'F0-001', accessible: false, targetType: 'event_venue' })).status, 501);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
