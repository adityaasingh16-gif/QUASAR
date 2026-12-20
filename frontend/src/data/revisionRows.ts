import type { RevisionRow } from './adminApi';

export function parseRevisionRows(response: unknown): RevisionRow[] {
  if (!response || typeof response !== 'object' || !('items' in response) || !Array.isArray(response.items)) {
    throw new Error('Unexpected revisions response. Please retry.');
  }
  const items: unknown[] = response.items;
  if (!items.every((row): row is RevisionRow => !!row && typeof row === 'object' &&
    'domain' in row && typeof row.domain === 'string' &&
    'revision' in row && typeof row.revision === 'string' &&
    'updated_at' in row && typeof row.updated_at === 'string')) {
    throw new Error('Unexpected revision record. Please retry.');
  }
  return items;
}
