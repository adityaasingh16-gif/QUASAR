import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AdminApiError,
  cancelAdminCondition,
  fetchCurrentAdmin,
  fetchRevisions,
  loginAdmin,
  logoutAdmin,
  normalizeAuthResponse,
  readCsrfCookie,
  visibleAdminTabs,
} from '../src/data/adminApi';

test('visibleAdminTabs enforces least-privilege RBAC across all 5 roles', () => {
  assert.deepEqual(visibleAdminTabs('super_admin'), ['overview', 'conditions', 'announcements', 'events', 'audit', 'users']);
  assert.deepEqual(visibleAdminTabs('campus_editor'), ['overview', 'conditions', 'announcements', 'events']);
  assert.deepEqual(visibleAdminTabs('event_manager'), ['overview', 'events']);
  assert.deepEqual(visibleAdminTabs('facilities_ops'), ['overview', 'conditions', 'announcements']);
  assert.deepEqual(visibleAdminTabs('viewer'), ['overview']);
  assert.deepEqual(visibleAdminTabs('unknown_role'), []);
});

test('readCsrfCookie extracts quasar_csrf token safely', () => {
  assert.equal(readCsrfCookie('foo=1; quasar_csrf=tok%2B123; bar=2'), 'tok+123');
  assert.equal(readCsrfCookie('foo=1'), '');
});

test('adminApi sends credentials, X-CSRF-Token, If-Match and propagates 401/403 without mock data', async () => {
  const originalFetch = globalThis.fetch;
  const originalDoc = (globalThis as { document?: { cookie: string } }).document;
  (globalThis as { document?: { cookie: string } }).document = { cookie: 'quasar_csrf=csrf-abc' };

  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/auth/login')) {
      return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }), { status: 401 });
    }
    if (String(url).endsWith('/admin/revisions')) {
      return new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Insufficient privileges' } }), { status: 403 });
    }
    return new Response(JSON.stringify({ id: 'cond-1', status: 'cancelled', version: 2 }), { status: 200 });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => loginAdmin('bad@example.com', 'wrong'),
      (err: unknown) => err instanceof AdminApiError && err.status === 401 && err.code === 'UNAUTHORIZED',
    );
    await assert.rejects(
      () => fetchRevisions(),
      (err: unknown) => err instanceof AdminApiError && err.status === 403 && err.code === 'FORBIDDEN',
    );
    const cancelled = await cancelAdminCondition('cond-1', 1);
    assert.equal(cancelled.version, 2);

    const cancelCall = calls[2];
    assert.equal(cancelCall.init?.credentials, 'include');
    const headers = cancelCall.init?.headers as Record<string, string>;
    assert.equal(headers['X-CSRF-Token'], 'csrf-abc');
    assert.equal(headers['If-Match'], '"1"');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDoc === undefined) {
      delete (globalThis as { document?: { cookie: string } }).document;
    } else {
      (globalThis as { document?: { cookie: string } }).document = originalDoc;
    }
  }
});

test('normalizeAuthResponse maps backend { user } DTO and rejects malformed payloads', () => {
  const normalized = normalizeAuthResponse({
    user: {
      id: 'admin-1',
      email: 'admin@vppcoe.local',
      displayName: 'Campus Admin',
      role: 'super_admin',
      permissions: ['audit:read', 'users:write'],
    },
  });
  assert.deepEqual(normalized, {
    userId: 'admin-1',
    email: 'admin@vppcoe.local',
    displayName: 'Campus Admin',
    role: 'super_admin',
    permissions: ['audit:read', 'users:write'],
  });

  assert.throws(
    () => normalizeAuthResponse({ userId: 'flat-legacy' }),
    (err: unknown) => err instanceof AdminApiError && err.code === 'INVALID_RESPONSE',
  );
  assert.throws(
    () => normalizeAuthResponse({ user: { id: 'a', email: 'a@b.c', displayName: 'A', role: 'not_a_role' } }),
    (err: unknown) => err instanceof AdminApiError && err.code === 'INVALID_RESPONSE',
  );
});

test('adminApi handles session restore, login, logout, failed logout, and 429 rate-limit responses', async () => {
  const originalFetch = globalThis.fetch;
  const originalDoc = (globalThis as { document?: { cookie: string } }).document;
  (globalThis as { document?: { cookie: string } }).document = { cookie: 'quasar_csrf=csrf-live-tok' };

  let logoutShouldFail = false;
  let rateLimited = false;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith('/auth/me')) {
      return new Response(JSON.stringify({
        user: { id: 'u-1', email: 'admin@vppcoe.local', displayName: 'Admin', role: 'super_admin', permissions: ['revisions:read'] },
      }), { status: 200 });
    }
    if (u.endsWith('/auth/login')) {
      if (rateLimited) {
        return new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Too many login attempts. Please try again later.' } }), { status: 429 });
      }
      return new Response(JSON.stringify({
        user: { id: 'u-1', email: 'admin@vppcoe.local', displayName: 'Admin', role: 'super_admin', permissions: ['revisions:read'] },
      }), { status: 200 });
    }
    if (u.endsWith('/auth/logout')) {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      assert.equal(headers['X-CSRF-Token'], 'csrf-live-tok');
      if (logoutShouldFail) {
        return new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Invalid CSRF token' } }), { status: 403 });
      }
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;

  try {
    const me = await fetchCurrentAdmin();
    assert.equal(me.userId, 'u-1');
    assert.equal(me.role, 'super_admin');

    const loggedIn = await loginAdmin('admin@vppcoe.local', 'StrongPass12345!');
    assert.equal(loggedIn.userId, 'u-1');

    await logoutAdmin();

    logoutShouldFail = true;
    await assert.rejects(
      () => logoutAdmin(),
      (err: unknown) => err instanceof AdminApiError && err.status === 403,
    );

    rateLimited = true;
    await assert.rejects(
      () => loginAdmin('admin@vppcoe.local', 'StrongPass12345!'),
      (err: unknown) => err instanceof AdminApiError && err.status === 429 && err.code === 'RATE_LIMITED',
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDoc === undefined) {
      delete (globalThis as { document?: { cookie: string } }).document;
    } else {
      (globalThis as { document?: { cookie: string } }).document = originalDoc;
    }
  }
});
