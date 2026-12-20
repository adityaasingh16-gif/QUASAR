import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { prepareCampusBundle, TABLES } from '../src/import/campus-bundle.mjs';
import { ImportConflict, persistCampus } from '../src/import/persist-campus.mjs';
import { compareCampusRows } from '../src/import/compare-campus.mjs';
import { readCampus } from '../src/import/campus-data.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bundle = await prepareCampusBundle(root, 'Test building');

test('readback comparison accepts Prisma byte arrays and rejects changed fields', () => {
  const definition = ['example', ['id'], ['id', 'content', 'record'], ['record']];
  const expected = [{ id: 'one', content: Buffer.from([1, 2]), record: { a: 1, b: 2 } }];
  compareCampusRows(definition, expected, [{ id: 'one', content: new Uint8Array([1, 2]), record: { b: 2, a: 1 } }]);
  assert.throws(() => compareCampusRows(definition, expected, []), ImportConflict);
  assert.throws(() => compareCampusRows(definition, expected, [{ ...expected[0], content: Buffer.from([1, 3]) }]), ImportConflict);
});

// In-memory query double. It checks application flow, not PostgreSQL behavior.
class MemoryClient {
  constructor(database = 'quasar_dev') {
    this.database = database;
    this.tables = Object.fromEntries(TABLES.map(([name]) => [name, new Map()]));
    this.runs = new Map();
  }
  async query(sql, args = []) {
    if (sql === 'SELECT current_database() AS database') return { rows: [{ database: this.database }] };
    if (sql.startsWith('BEGIN')) {
      this.snapshot = { tables: Object.fromEntries(Object.entries(this.tables).map(([k, v]) => [k, new Map(v)])), runs: new Map(this.runs) };
      return {};
    }
    if (sql === 'ROLLBACK') { Object.assign(this, this.snapshot); return {}; }
    if (sql === 'COMMIT') { this.snapshot = null; return {}; }
    if (sql.startsWith('INSERT INTO quasar.import_runs')) {
      const id = String(this.runs.size + 1);
      this.runs.set(id, { document: args[0], status: 'running' });
      return { rows: [{ id }], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE quasar.import_runs')) {
      this.runs.set(args[0], { ...this.runs.get(args[0]), status: 'completed', counts: JSON.parse(args[1]) });
      return { rowCount: 1 };
    }
    const match = sql.match(/(?:INSERT INTO|FROM) quasar\."(\w+)"/);
    if (!match) throw new Error(`Unexpected query: ${sql}`);
    const [name, keys, columns, jsonColumns] = TABLES.find(([table]) => table === match[1]);
    if (this.failTable === name) throw new Error('Simulated database failure');
    const key = row => JSON.stringify(keys.map(k => row[k]));
    if (sql.startsWith('INSERT')) {
      let rowCount = 0;
      for (let i = 0; i < args.length; i += columns.length) {
        const row = Object.fromEntries(columns.map((col, j) => [col, jsonColumns.includes(col) ? JSON.parse(args[i + j]) : args[i + j]]));
        if (!this.tables[name].has(key(row))) { this.tables[name].set(key(row), row); rowCount++; }
      }
      return { rowCount };
    }
    return { rows: [...this.tables[name].values()].filter(row => args[0].includes(row[keys[0]])) };
  }
}

test('bundle preserves source bytes, all records, ordered via points and images', async () => {
  const { source, sourceBytes } = await readCampus(root);
  assert.equal(bundle.documentId, createHash('sha256').update(sourceBytes).digest('hex'));
  assert.deepEqual(bundle.rows.source_documents[0].content, sourceBytes);
  assert.equal(bundle.rows.rooms.length, 160);
  assert.equal(bundle.rows.nav_nodes.length, 468);
  assert.equal(bundle.rows.nav_edges.length, 492);
  assert.equal(bundle.rows.unlocated_spaces.length, 2);
  assert.equal(bundle.rows.floor_asset_variants.length, 14);
  const records = new Map(bundle.rows.source_records.map(r => [r.id, r]));
  for (const room of bundle.rows.rooms) assert.deepEqual(records.get(room.source_record_id).record, source.rooms.find(r => r.id === room.id));
  const points = new Map();
  for (const p of bundle.rows.nav_edge_via_points) {
    if (!points.has(p.edge_id)) points.set(p.edge_id, []);
    points.get(p.edge_id).push([p.x, p.z]);
  }
  for (const edge of bundle.rows.nav_edges) {
    const original = records.get(edge.source_record_id).record;
    assert.equal(edge.node_a_id, original.a);
    assert.equal(edge.node_b_id, original.b);
    assert.equal(edge.via_present, Object.hasOwn(original, 'via'));
    assert.deepEqual(points.get(edge.id) ?? [], original.via ?? []);
  }
});

test('repeat import leaves all baseline rows unchanged', async () => {
  const client = new MemoryClient();
  const first = await persistCampus(client, bundle);
  const second = await persistCampus(client, bundle);
  for (const [name, rows] of Object.entries(bundle.rows)) {
    assert.deepEqual(first.counts[name], { inserted: rows.length, unchanged: 0 });
    assert.deepEqual(second.counts[name], { inserted: 0, unchanged: rows.length });
  }
  assert.equal(client.runs.size, 2);
});

test('existing differences abort and roll back the run', async () => {
  const client = new MemoryClient();
  await persistCampus(client, bundle);
  const [key, room] = client.tables.rooms.entries().next().value;
  client.tables.rooms.set(key, { ...room, name: 'Changed locally' });
  await assert.rejects(persistCampus(client, bundle), ImportConflict);
  assert.equal(client.tables.rooms.get(key).name, 'Changed locally');
  assert.equal(client.runs.size, 1);
});

test('a failure rolls back all inserted rows and the run', async () => {
  const client = new MemoryClient();
  client.failTable = 'nav_edges';
  await assert.rejects(persistCampus(client, bundle), /Simulated database failure/);
  assert.equal(client.runs.size, 0);
  assert.ok(Object.values(client.tables).every(table => table.size === 0));
});

test('rejects an unexpected database before beginning a transaction', async () => {
  const client = new MemoryClient('quasar_phase04_validation');
  await assert.rejects(persistCampus(client, bundle), ImportConflict);
  assert.equal(client.snapshot, undefined);
});
