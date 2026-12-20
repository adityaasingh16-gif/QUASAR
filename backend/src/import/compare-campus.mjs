import { isDeepStrictEqual } from 'node:util';

export class ImportConflict extends Error {}

export const rowKey = (row, keys) => JSON.stringify(keys.map(key => row[key]));

function normalized(value, isJson) {
  if (isJson) return JSON.parse(JSON.stringify(value));
  if (value instanceof Uint8Array) return Buffer.from(value);
  return typeof value === 'number' && Object.is(value, -0) ? 0 : value;
}

// Compare only source-owned columns; database-generated timestamps are excluded.
export function compareCampusRows(definition, expectedRows, actualRows) {
  const [table, keys, columns, jsonColumns] = definition;
  const json = new Set(jsonColumns);
  const actual = new Map(actualRows.map(row => [rowKey(row, keys), row]));
  const seen = new Set();
  for (const row of expectedRows) {
    const key = rowKey(row, keys);
    if (seen.has(key)) throw new ImportConflict(`Duplicate ${table} key ${key}`);
    seen.add(key);
    const stored = actual.get(key);
    if (!stored) throw new ImportConflict(`Conflicting or missing ${table} key ${key}`);
    for (const col of columns) {
      if (!isDeepStrictEqual(normalized(row[col], json.has(col)), normalized(stored[col], json.has(col))))
        throw new ImportConflict(`Existing ${table} key ${key} differs in ${col}; reconciliation required`);
    }
  }
}
