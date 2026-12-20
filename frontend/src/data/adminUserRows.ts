import type { AdminUserEntry } from './adminApi';

export function parseAdminUserRows(response: unknown): AdminUserEntry[] {
  if (!response || typeof response !== 'object' || !('items' in response) || !Array.isArray(response.items)) {
    throw new Error('Unexpected administrator list response. Please retry.');
  }
  const items: unknown[] = response.items;
  if (!items.every((row): row is AdminUserEntry => !!row && typeof row === 'object' &&
    'id' in row && typeof row.id === 'string' &&
    'email' in row && typeof row.email === 'string' &&
    'display_name' in row && typeof row.display_name === 'string' &&
    'role' in row && typeof row.role === 'string' &&
    'is_active' in row && typeof row.is_active === 'boolean' &&
    'version' in row && typeof row.version === 'number' && Number.isFinite(row.version))) {
    throw new Error('Unexpected administrator list record. Please retry.');
  }
  return items;
}
