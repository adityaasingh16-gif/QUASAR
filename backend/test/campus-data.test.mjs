import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildImportPlan, edgeKey, inspectCampus, mapCampus, readCampus } from '../src/import/campus-data.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { source, assets } = await readCampus(root);

test('source inventory and references match the recorded baseline', () => {
  const { errors, counts } = inspectCampus(source);
  assert.deepEqual(errors, []);
  assert.deepEqual(counts, { floors: 7, rooms: 160, nodes: 468, edges: 492, unlocated: 2,
    edgesWithVia: 170, statuses: { 'cross-checked': 103, conflict: 10, 'drawing-only': 47 } });
});

test('mapping retains source fields and derives direction-independent edge keys', () => {
  const mapped = mapCampus(source);
  for (let i = 0; i < source.edges.length; i++) {
    const { id, ...original } = mapped.edges[i];
    assert.deepEqual(original, source.edges[i]);
    assert.equal(id, edgeKey({ ...original, a: original.b, b: original.a }));
  }
  assert.equal(new Set(mapped.edges.map(e => e.id)).size, source.edges.length);
  assert.deepEqual(mapped.rooms, source.rooms);
  assert.deepEqual(mapped.nodes, source.nodes);
});

test('rejects duplicate edges and missing endpoints', () => {
  const copy = structuredClone(source);
  copy.edges.push({ ...copy.edges[0], a: copy.edges[0].b, b: copy.edges[0].a });
  copy.edges[1].a = 'missing-node';
  const { errors } = inspectCampus(copy);
  assert.ok(errors.some(e => e.startsWith('Duplicate edge:')));
  assert.ok(errors.some(e => e.startsWith('Invalid endpoints:')));
  assert.throws(() => mapCampus(copy));
});

test('preserves both image variants for each floor without selecting one', () => {
  assert.equal(assets.length, source.floors.length * 2);
  for (const floor of source.floors) {
    const variants = assets.filter(a => a.floor === floor.level);
    assert.deepEqual(variants.map(a => a.variant).sort(), ['embedded_registered', 'overlay_sheet']);
    assert.notEqual(variants[0].sha256, variants[1].sha256);
    for (const asset of variants) {
      assert.match(asset.sha256, /^[a-f0-9]{64}$/);
      assert.ok(asset.width > 0 && asset.height > 0);
      assert.equal(asset.format, 'jpeg');
    }
  }
});

test('import preview preserves references and leaves image choices unset', () => {
  const plan = buildImportPlan(source, assets);
  const floors = new Set(plan.floors.map(f => f.id));
  const cores = new Set(plan.cores.map(c => c.id));
  assert.equal(plan.rooms.length, source.rooms.length);
  assert.equal(plan.nodes.length, source.nodes.length);
  assert.equal(plan.edges.length, source.edges.length);
  assert.equal(new Set(plan.unlocated.map(r => r.id)).size, source.meta.unlocated.length);
  for (const row of [...plan.rooms, ...plan.nodes, ...plan.landings, ...plan.assets]) {
    assert.ok(floors.has(row.floorId));
  }
  for (const row of plan.landings) assert.ok(cores.has(row.coreId));
  for (const row of plan.edges) assert.ok(floors.has(row.floorA) && floors.has(row.floorB));
  assert.ok(plan.assets.every(a => a.canonical === false));
  assert.deepEqual(plan.rooms.map(r => r.source), source.rooms);
});

test('preserves every via array and detects malformed geometry', () => {
  const plan = buildImportPlan(source, assets);
  for (const edge of plan.edges) {
    assert.deepEqual(edge.source, source.edges[edge.ordinal]);
    assert.deepEqual(edge.source.via, source.edges[edge.ordinal].via);
  }
  const copy = structuredClone(source);
  copy.edges[0].via = 'invalid';
  copy.rooms[0].poly = null;
  assert.ok(inspectCampus(copy).errors.some(e => e.startsWith('Invalid edge geometry:')));
  assert.ok(inspectCampus(copy).errors.some(e => e.startsWith('Invalid geometry:')));
});

test('rejects ambiguous derived edge keys', () => {
  const copy = structuredClone(source);
  copy.edges[0].a = 'a<->b';
  assert.ok(inspectCampus(copy).errors.includes('Invalid edge key components'));
  assert.throws(() => edgeKey(copy.edges[0]));
});
