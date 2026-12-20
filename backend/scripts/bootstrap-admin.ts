import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { hashPassword } from '../src/security/password';

export interface BootstrapClient {
  connect(): Promise<void>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  end(): Promise<void>;
}

export interface BootstrapDeps {
  env?: NodeJS.ProcessEnv;
  createClient?: (connectionString: string) => BootstrapClient;
}

/**
 * First-admin CLI bootstrap function.
 * Must be run with an elevated migration/bootstrap DB URL (`QUASAR_DEV_DATABASE_URL`),
 * NEVER with the runtime `quasar_app_login` credential.
 * Serializes concurrent bootstrap attempts via `pg_advisory_xact_lock` and refuses
 * to run if any active `super_admin` (`role = 'super_admin' AND is_active = true`) exists.
 */
export async function bootstrapAdmin(deps: BootstrapDeps = {}) {
  const env = deps.env ?? process.env;
  const url = env.QUASAR_DEV_DATABASE_URL;
  const email = env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.BOOTSTRAP_ADMIN_PASSWORD;
  const displayName = env.BOOTSTRAP_ADMIN_NAME?.trim() || 'Super Administrator';

  if (!url) throw new Error('QUASAR_DEV_DATABASE_URL is required');
  if (decodeURIComponent(new URL(url).pathname) !== '/quasar_dev') {
    throw new Error('Bootstrap requires database quasar_dev');
  }
  if (!email || !password) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are required');
  }

  const passwordHash = await hashPassword(password);
  const client: BootstrapClient = deps.createClient
    ? deps.createClient(url)
    : (new pg.Client({ connectionString: url }) as unknown as BootstrapClient);

  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('quasar.bootstrap_super_admin'))`);
    const existing = await client.query<{ count: string }>(
      "SELECT count(*) AS count FROM quasar.admin_users WHERE role = 'super_admin' AND is_active = true",
    );
    if (Number(existing.rows[0]?.count ?? 0) > 0) {
      throw new Error('Bootstrap aborted: an active super_admin account already exists');
    }
    const id = `admin-${randomUUID()}`;
    await client.query(
      `INSERT INTO quasar.admin_users(id, email, display_name, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, 'super_admin', true)`,
      [id, email, displayName, passwordHash],
    );
    await client.query('COMMIT');
    const result = { event: 'bootstrap_admin_created', id, role: 'super_admin' as const };
    console.log(JSON.stringify(result));
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

const isDirectEntry =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntry) {
  bootstrapAdmin().catch((error) => {
    console.error('Admin bootstrap failed:', error instanceof Error ? error.message : 'Unknown error');
    process.exitCode = 1;
  });
}
