import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createCampusClient } from '../src/db/application';
import { prepareCampusBundle, TABLES } from '../src/import/campus-bundle.mjs';
import { compareCampusRows } from '../src/import/compare-campus.mjs';

const url = process.env.QUASAR_DEV_DATABASE_URL;
const buildingName = process.env.QUASAR_BUILDING_NAME;
if (!url || !buildingName) throw new Error('Development URL and building name are required');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bundle = await prepareCampusBundle(root, buildingName);
const prisma = createCampusClient(url);
try {
  const [identity] = await prisma.$queryRaw<Array<{ database: string; schema: string | null }>>`
    SELECT current_database() AS database, current_schema() AS schema
  `;
  if (identity.database !== 'quasar_dev') throw new Error('Unexpected database');
  type Delegate = { findMany(args: {
    where: Record<string, { in: string[] }>; select: Record<string, boolean>;
  }): Promise<Array<Record<string, unknown>>> };
  const delegates = prisma as unknown as Record<string, Delegate>;
  const definitions = TABLES as unknown as Array<[string, string[], string[], string[]]>;
  const counts: Record<string, number> = {};
  for (const definition of definitions) {
    const [table, keys, columns] = definition;
    const expected = bundle.rows[table] as Array<Record<string, unknown>>;
    const firstKey = keys[0];
    const values = [...new Set(expected.map(row => String(row[firstKey])))];
    const actual: Array<Record<string, unknown>> = [];
    for (let start = 0; start < values.length; start += 500) {
      actual.push(...await delegates[table].findMany({
        where: { [firstKey]: { in: values.slice(start, start + 500) } },
        select: Object.fromEntries(columns.map(column => [column, true])),
      }));
    }
    if (actual.length !== expected.length) throw new Error(`Imported ${table} count differs from source`);
    compareCampusRows(definition, expected, actual);
    counts[table] = actual.length;
  }
  const raw = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) AS count FROM quasar.rooms WHERE building_id = 'campus-building'`;
  if (raw[0].count !== BigInt(counts.rooms)) throw new Error('Qualified room count differs from source');
  console.log(JSON.stringify({ database: identity.database, currentSchema: identity.schema, counts, qualifiedRoomCount: Number(raw[0].count) }, null, 2));
} finally {
  await prisma.$disconnect();
}
