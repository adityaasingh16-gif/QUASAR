import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app';
import { createCampusService, roomPayload, type CampusService } from '../src/services/campus';
import { prepareCampusBundle } from '../src/import/campus-bundle.mjs';
import { readCampus } from '../src/import/campus-data.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const room = {
  id: 'F0-012', room_no: '012', name: 'Administration', category: 'office',
  floor_level: 0, wing: 'A', polygon: [[0, 0], [1, 0], [1, 1]], door: [0, 0],
  drawing_area: null, schedule_type: null, schedule_area: null, department_raw: null,
  traced_area: 1, status: 'cross-checked', note: null, source_page: 1,
};

test('room mapping retains provenance and geometry', () => {
  const result = roomPayload(room as Parameters<typeof roomPayload>[0]);
  assert.equal(result.id, room.id);
  assert.equal(result.status, 'cross-checked');
  assert.deepEqual(result.poly, room.polygon);
  assert.equal(result.department, null);
});

test('room service applies pagination and deterministic ordering', async () => {
  const calls: unknown[] = [];
  const db = {
    rooms: {
      findMany: async (args: unknown) => { calls.push(args); return [room]; },
      count: async (args: unknown) => { calls.push(args); return 1; },
      findFirst: async () => room,
    },
  };
  const service = createCampusService(db as unknown as Parameters<typeof createCampusService>[0]);
  const result = await service.rooms({ q: 'admin', floor: 0, page: 2, limit: 10 });
  assert.equal(result.total, 1);
  assert.equal(result.items[0].no, '012');
  assert.deepEqual(calls[0], {
    where: { building_id: 'campus-building', floor_level: 0,
      OR: ['room_no', 'name', 'category', 'wing', 'department_raw'].map(field => ({
        [field]: { contains: 'admin', mode: 'insensitive' },
      })) },
    orderBy: { id: 'asc' }, skip: 10, take: 10,
  });
  assert.equal((await service.room(room.id))?.availability_status, null);
});

test('map and graph payloads preserve the source through the data mapping', async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const { source } = await readCampus(root);
  const { rows } = await prepareCampusBundle(root, 'Test building');
  const floors = rows.floors as Array<{ level: number }>;
  const rooms = rows.rooms as Array<{ floor_id: string }>;
  const edges = rows.nav_edges as Array<{ id: string }>;
  const points = rows.nav_edge_via_points as Array<{ edge_id: string; ordinal: number }>;
  const db = {
    campuses: { findUnique: async () => rows.campuses[0] },
    floors: {
      findMany: async () => rows.floors,
      findFirst: async ({ where }: { where: { level: number } }) => floors.find(f => f.level === where.level),
    },
    vertical_cores: { findMany: async () => rows.vertical_cores },
    rooms: {
      findMany: async ({ where }: { where: { floor_id: string } }) => rooms.filter(r => r.floor_id === where.floor_id),
    },
    nav_nodes: { findMany: async () => rows.nav_nodes },
    nav_edges: { findMany: async () => edges.map(e => ({
      ...e, via_points: points.filter(p => p.edge_id === e.id).sort((a, b) => a.ordinal - b.ordinal),
    })) },
  };
  const service = createCampusService(db as unknown as Parameters<typeof createCampusService>[0]);
  const bundle = await service.mapBundle();
  assert.ok(bundle);
  assert.deepEqual(bundle.campus.meta, source.meta);
  assert.deepEqual(bundle.cores.stairs, source.core.stairs);
  assert.deepEqual(bundle.cores.lifts, source.core.lifts);
  assert.deepEqual(bundle.cores.ms, source.core.ms);
  assert.deepEqual(bundle.cores.msStair, source.core.msStair);
  assert.ok(bundle.floors.every(f => f.underlayUrl === null));
  for (const floor of source.floors) {
    const result = await service.floorGeometry(floor.level);
    assert.ok(result);
    assert.deepEqual(result.floor.underlay.corners, floor.underlay.corners);
    const original = (source.rooms as Array<{ id: string; floor: number }>).filter(r => r.floor === floor.level);
    assert.deepEqual(new Map(result.rooms.map(r => [r.id, r])), new Map(original.map(r => [r.id, r])));
  }
  assert.deepEqual(await service.navigationGraph(), { nodes: source.nodes, edges: source.edges });
});

test('HTTP read endpoints and request errors with a service double', async () => {
  let filters: unknown;
  const service = {
    health: async () => ({ status: 'ok', db: 'connected' }),
    overview: async () => ({ roomCount: 1 }),
    buildings: async () => [{ id: 'campus-building', name: 'Campus building' }],
    building: async (id: string) => id === 'campus-building' ? { id } : null,
    mapBundle: async () => null,
    floors: async () => [{ level: 0, name: 'Ground Floor' }],
    floorGeometry: async (level: number) => level === 0 ? { floor: { level }, rooms: [] } : null,
    rooms: async (value: unknown) => { filters = value; return { items: [], total: 0 }; },
    roomFacets: async () => ({ categories: ['office'] }),
    room: async (id: string) => id === room.id ? { id } : null,
    unlocated: async () => [],
  } as unknown as CampusService;
  const server = createApp(service).listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/v1';
  try {
    assert.equal((await fetch(base + '/health')).status, 200);
    assert.equal((await fetch(base + '/campus/overview')).status, 200);
    assert.equal((await fetch(base + '/buildings')).status, 200);
    assert.equal((await fetch(base + '/buildings/campus-building')).status, 200);
    assert.equal((await fetch(base + '/buildings/missing')).status, 404);
    assert.equal((await fetch(base + '/floors/0/geometry')).status, 200);
    assert.equal((await fetch(base + '/floors/9/geometry')).status, 404);
    assert.equal((await fetch(base + '/map/bundle')).status, 404);
    assert.equal((await fetch(base + '/rooms/F0-012')).status, 200);
    assert.deepEqual(await (await fetch(base + '/rooms/facets')).json(), { categories: ['office'] });
    assert.equal((await fetch(base + '/rooms/missing')).status, 404);
    assert.equal((await fetch(base + '/rooms?q=admin&floor=0&page=2&limit=10')).status, 200);
    assert.deepEqual(filters, { q: 'admin', floor: 0, page: 2, limit: 10, category: undefined, wing: undefined, status: undefined });
    const invalid = await fetch(base + '/rooms?limit=101');
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json() as { error: { code: string } }).error.code, 'VALIDATION_ERROR');
    assert.equal((await fetch(base + '/rooms?includeEvents=true')).status, 501);
    assert.equal((await fetch(base + '/floors/nope/geometry')).status, 400);
    assert.equal((await fetch(base + '/unlocated-spaces')).status, 200);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
