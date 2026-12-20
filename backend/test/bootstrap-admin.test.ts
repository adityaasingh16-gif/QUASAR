import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAdmin, type BootstrapClient } from '../scripts/bootstrap-admin';

interface StoredAdminRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  role: string;
  is_active: boolean;
}

function createIsolatedBootstrapStore(initialRows: StoredAdminRow[]) {
  const rows = initialRows.map((r) => ({ ...r }));
  let lockHeld = false;
  const waiters: Array<() => void> = [];

  const acquireLock = async () => {
    while (lockHeld) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    lockHeld = true;
  };

  const releaseLock = () => {
    lockHeld = false;
    const next = waiters.shift();
    if (next) next();
  };

  const createClient = (): BootstrapClient => {
    let staged: StoredAdminRow | null = null;
    let holdsLock = false;
    return {
      connect: async () => undefined,
      query: async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
        if (sql === 'BEGIN') return { rows: [] as T[] };
        if (sql.includes('pg_advisory_xact_lock')) {
          await acquireLock();
          holdsLock = true;
          return { rows: [] as T[] };
        }
        if (sql.includes("role = 'super_admin' AND is_active = true")) {
          const count = rows.filter((r) => r.role === 'super_admin' && r.is_active).length;
          return { rows: [{ count: String(count) }] as unknown as T[] };
        }
        if (sql.startsWith('INSERT INTO quasar.admin_users')) {
          const [id, email, display_name, password_hash] = params as [string, string, string, string];
          if (rows.some((r) => r.email === email)) {
            throw new Error('duplicate email');
          }
          staged = { id, email, display_name, password_hash, role: 'super_admin', is_active: true };
          return { rows: [] as T[] };
        }
        if (sql === 'COMMIT') {
          if (staged) rows.push(staged);
          staged = null;
          if (holdsLock) { holdsLock = false; releaseLock(); }
          return { rows: [] as T[] };
        }
        if (sql === 'ROLLBACK') {
          staged = null;
          if (holdsLock) { holdsLock = false; releaseLock(); }
          return { rows: [] as T[] };
        }
        throw new Error(`Unexpected SQL in mock: ${sql}`);
      },
      end: async () => {
        if (holdsLock) { holdsLock = false; releaseLock(); }
      },
    };
  };

  return { rows, createClient };
}

const VALID_ENV = {
  QUASAR_DEV_DATABASE_URL: 'postgresql://quasar_migrator_login:pw@localhost:5432/quasar_dev?schema=quasar',
  BOOTSTRAP_ADMIN_EMAIL: 'first.admin@vppcoe.local',
  BOOTSTRAP_ADMIN_PASSWORD: 'StrongBootstrap!Password2026',
  BOOTSTRAP_ADMIN_NAME: 'Campus Super Admin',
};

test('bootstrapAdmin succeeds when 3 inactive historical super_admin records exist', async () => {
  const store = createIsolatedBootstrapStore([
    { id: 'u1', email: 'h1@vppcoe.local', display_name: 'H1', password_hash: 'hash-1', role: 'super_admin', is_active: false },
    { id: 'u2', email: 'h2@vppcoe.local', display_name: 'H2', password_hash: 'hash-2', role: 'super_admin', is_active: false },
    { id: 'u3', email: 'h3@vppcoe.local', display_name: 'H3', password_hash: 'hash-3', role: 'super_admin', is_active: false },
  ]);

  const res = await bootstrapAdmin({ env: VALID_ENV, createClient: store.createClient });
  assert.equal(res.event, 'bootstrap_admin_created');
  assert.equal(res.role, 'super_admin');
  assert.equal(store.rows.length, 4);
  assert.equal(store.rows.filter((r) => r.role === 'super_admin' && r.is_active).length, 1);
  assert.equal(store.rows.filter((r) => r.role === 'super_admin' && !r.is_active).length, 3);
});

test('bootstrapAdmin rejects when an active super_admin already exists', async () => {
  const store = createIsolatedBootstrapStore([
    { id: 'u1', email: 'active@vppcoe.local', display_name: 'Active', password_hash: 'hash-1', role: 'super_admin', is_active: true },
  ]);

  await assert.rejects(
    () => bootstrapAdmin({ env: VALID_ENV, createClient: store.createClient }),
    /an active super_admin account already exists/,
  );
  assert.equal(store.rows.length, 1);
});

test('bootstrapAdmin rejects missing env vars, wrong DB, and weak passwords', async () => {
  const store = createIsolatedBootstrapStore([]);
  await assert.rejects(
    () => bootstrapAdmin({ env: { ...VALID_ENV, QUASAR_DEV_DATABASE_URL: undefined }, createClient: store.createClient }),
    /QUASAR_DEV_DATABASE_URL is required/,
  );
  await assert.rejects(
    () => bootstrapAdmin({
      env: { ...VALID_ENV, QUASAR_DEV_DATABASE_URL: 'postgresql://u:p@localhost:5432/quasar_phase04_validation' },
      createClient: store.createClient,
    }),
    /Bootstrap requires database quasar_dev/,
  );
  await assert.rejects(
    () => bootstrapAdmin({ env: { ...VALID_ENV, BOOTSTRAP_ADMIN_EMAIL: '' }, createClient: store.createClient }),
    /BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are required/,
  );
  await assert.rejects(
    () => bootstrapAdmin({ env: { ...VALID_ENV, BOOTSTRAP_ADMIN_PASSWORD: 'short' }, createClient: store.createClient }),
    /at least 14 characters/,
  );
});

test('bootstrapAdmin prevents duplicate active super_admin under concurrent execution', async () => {
  const store = createIsolatedBootstrapStore([
    { id: 'u1', email: 'h1@vppcoe.local', display_name: 'H1', password_hash: 'hash-1', role: 'super_admin', is_active: false },
  ]);

  const results = await Promise.allSettled([
    bootstrapAdmin({ env: VALID_ENV, createClient: store.createClient }),
    bootstrapAdmin({
      env: { ...VALID_ENV, BOOTSTRAP_ADMIN_EMAIL: 'second.admin@vppcoe.local' },
      createClient: store.createClient,
    }),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(store.rows.filter((r) => r.role === 'super_admin' && r.is_active).length, 1);
});
