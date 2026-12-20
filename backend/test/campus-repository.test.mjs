import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareCampusBundle } from '../src/import/campus-bundle.mjs';
import { readCampus } from '../src/import/campus-data.mjs';
import { createCampusService } from '../src/services/campus.ts';
import { createApp } from '../src/app.ts';
import { ApiCampusRepository } from '../../frontend/src/data/campusApi.ts';

test('API repository reconstructs source geometry and graph through HTTP', async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const { source } = await readCampus(root);
  const { rows } = await prepareCampusBundle(root, 'Test building');
  const db = {
    campuses: { findUnique: async () => rows.campuses[0] },
    floors: {
      findMany: async () => rows.floors,
      findFirst: async ({ where }) => rows.floors.find(f => f.level === where.level),
    },
    vertical_cores: { findMany: async () => rows.vertical_cores },
    rooms: { findMany: async ({ where }) => rows.rooms.filter(r => r.floor_id === where.floor_id) },
    nav_nodes: { findMany: async () => rows.nav_nodes },
    nav_edges: { findMany: async () => rows.nav_edges.map(e => ({
      ...e, via_points: rows.nav_edge_via_points.filter(p => p.edge_id === e.id).sort((a, b) => a.ordinal - b.ordinal),
    })) },
  };
  const server = createApp(createCampusService(db)).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const originalFetch = globalThis.fetch;
  const base = 'http://127.0.0.1:' + server.address().port;
  globalThis.fetch = (url, options) => originalFetch(typeof url === 'string' && url.startsWith('/api/v1') ? base + url : url, options);
  try {
    const campus = await new ApiCampusRepository().load();
    assert.deepEqual(campus.meta, source.meta);
    assert.deepEqual(campus.core, source.core);
    assert.deepEqual(campus.entry, source.entry);
    assert.deepEqual(campus.shell, source.shell);
    assert.deepEqual(campus.solar, source.solar);
    assert.deepEqual(campus.nodes, source.nodes);
    assert.deepEqual(campus.edges, source.edges);
    assert.deepEqual(campus.rooms, source.rooms);
    // JSON responses represent negative zero as zero.
    const expectedFloors = source.floors.map(f => ({ ...f, underlay: { ...f.underlay, uri: null } }));
    assert.deepEqual(campus.floors, JSON.parse(JSON.stringify(expectedFloors)));
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
