import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { prepareCampusBundle } from '../src/import/campus-bundle.mjs';
import { ImportConflict, persistCampus } from '../src/import/persist-campus.mjs';

const { values } = parseArgs({ options: {
  apply: { type: 'boolean', default: false }, 'building-name': { type: 'string' },
} });
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

try {
  const bundle = await prepareCampusBundle(root, values['building-name']);
  if (!values.apply) {
    console.log(JSON.stringify({ mode: 'dry-run', documentId: bundle.documentId,
      rows: Object.fromEntries(Object.entries(bundle.rows).map(([table, rows]) => [table, rows.length])) }, null, 2));
  } else {
    const url = process.env.QUASAR_IMPORTER_DATABASE_URL;
    if (!url || decodeURIComponent(new URL(url).pathname) !== '/quasar_dev')
     throw new ImportConflict('QUASAR_IMPORTER_DATABASE_URL must target quasar_dev');
    const { default: pg } = await import('pg');
    const client = new pg.Client({ connectionString: url });
    try {
      await client.connect();
      console.log(JSON.stringify(await persistCampus(client, bundle), null, 2));
    } finally {
      await client.end();
    }
  }
} catch (error) {
  console.error(error instanceof ImportConflict ? error.message : 'Campus import failed. Check the source and database availability.');
  process.exitCode = 1;
}
