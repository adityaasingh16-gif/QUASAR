import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdminUsersListState } from '../src/components/AdminUsersListState';
import { fetchAdminUsers } from '../src/data/adminApi';
import { parseAdminUserRows } from '../src/data/adminUserRows';

const user = { id: 'test-user', email: 'example@example.invalid', display_name: 'Example', role: 'viewer', is_active: true, version: 1 };

test('administrator list unwraps items and preserves an empty list', () => {
  assert.deepEqual(parseAdminUserRows({ items: [user] }), [user]);
  assert.deepEqual(parseAdminUserRows({ items: [] }), []);
});

test('administrator list rejects malformed responses', () => {
  for (const value of [null, [], {}, { items: null }, { items: [null] }, { items: [{ ...user, version: null }] }]) {
    assert.throws(() => parseAdminUserRows(value), /Unexpected administrator list/);
  }
});

test('administrator list request propagates response and failure', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ items: [user] });
    assert.deepEqual(await fetchAdminUsers(), [user]);
    globalThis.fetch = async () => Response.json({ error: { message: 'Unavailable' } }, { status: 500 });
    await assert.rejects(fetchAdminUsers(), /Unavailable/);
  } finally { globalThis.fetch = original; }
});

test('administrator list renders loading, empty, error and content states', () => {
  const render = (count: number | null, error = '') => renderToStaticMarkup(
    <AdminUsersListState count={count} error={error} loading={false} onRetry={() => {}}>
      <span>Example</span>
    </AdminUsersListState>,
  );
  assert.match(render(null), /Loading administrators/);
  assert.match(render(0), /No administrator accounts/);
  assert.match(render(null, 'Could not load'), /role="alert"/);
  assert.match(render(null, 'Could not load'), /Retry/);
  assert.match(render(1), /Example/);
});
