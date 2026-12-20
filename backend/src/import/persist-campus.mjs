import { TABLES } from './campus-bundle.mjs';
import { compareCampusRows, ImportConflict } from './compare-campus.mjs';

export { ImportConflict };

const quote = name => `"${name}"`;

async function insertAndCompare(client, definition, rows) {
  const [table, keys, columns, jsonColumns] = definition;
  const json = new Set(jsonColumns);
  const target = `quasar.${quote(table)}`;
  const names = columns.map(quote).join(', ');
  let inserted = 0;
  for (const row of rows) {
    for (const col of columns) if (!Object.hasOwn(row, col) || row[col] === undefined)
      throw new ImportConflict(`Missing ${table}.${col}`);
  }
  for (let start = 0; start < rows.length; start += 100) {
    const batch = rows.slice(start, start + 100), values = [];
    const tuples = batch.map(row => `(${columns.map(col => {
      values.push(json.has(col) ? JSON.stringify(row[col]) : row[col]);
      return `$${values.length}${json.has(col) ? '::jsonb' : ''}`;
    }).join(', ')})`);
    const result = await client.query(`INSERT INTO ${target} (${names}) VALUES ${tuples.join(', ')} ON CONFLICT DO NOTHING`, values);
    inserted += result.rowCount;
  }
  // Fetch only keys in this import. Compare existing data before allowing commit.
  const firstKey = keys[0], firstValues = [...new Set(rows.map(r => r[firstKey]))];
  const actual = [];
  for (let start = 0; start < firstValues.length; start += 500) {
    const result = await client.query(`SELECT ${names} FROM ${target} WHERE ${quote(firstKey)} = ANY($1::text[])`,
      [firstValues.slice(start, start + 500)]);
    actual.push(...result.rows);
  }
  compareCampusRows(definition, rows, actual);
  return { inserted, unchanged: rows.length - inserted };
}

// The caller supplies one dedicated PostgreSQL client. No schema is created here.
export async function persistCampus(client, bundle) {
  const identity = await client.query('SELECT current_database() AS database');
  if (identity.rows[0]?.database !== 'quasar_dev') throw new ImportConflict('Import requires database quasar_dev');
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  try {
    // The document is inserted first so the run can reference it.
    const counts = {};
    counts.source_documents = await insertAndCompare(client, TABLES[0], bundle.rows.source_documents);
    const run = await client.query("INSERT INTO quasar.import_runs (document_id, status) VALUES ($1, 'running') RETURNING id", [bundle.documentId]);
    for (const definition of TABLES.slice(1)) {
      const [name] = definition;
      counts[name] = await insertAndCompare(client, definition, bundle.rows[name]);
    }
    await client.query("UPDATE quasar.import_runs SET status = 'completed', finished_at = now(), counts = $2::jsonb WHERE id = $1",
      [run.rows[0].id, JSON.stringify(counts)]);
    await client.query('COMMIT');
    return { runId: run.rows[0].id, counts };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* Preserve the original failure. */ }
    throw error;
  }
}
