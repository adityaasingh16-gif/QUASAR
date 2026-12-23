import 'dotenv/config';
import { createCampusClient } from './db/application';
import { createPgAdminRepository, createPgAuthRepository } from './db/phase4-pg';
import { createPgPhase5Repository } from './db/phase5-pg';
import { createCampusService } from './services/campus';
import { createAuthService } from './services/auth';
import { createAdminService } from './services/admin';
import { createLifecycleWorker, createOutboxTailer, createPhase5Service } from './services/events-conditions';
import { createPgPhase67Repository } from './db/phase6-7-pg';
import { createPhase67Service } from './services/phase6-7';
import { loadKeyRingFromEnv } from './security/tokens';
import { createApp, type Phase4Options, type Phase5Options, type Phase67Options } from './app';

const url = process.env.QUASAR_APP_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error('QUASAR_APP_DATABASE_URL or DATABASE_URL is required');
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

async function main() {
  const db = createCampusClient(url!);
  const service = createCampusService(db);
  try {
    await service.health();
  } catch {
    await db.$disconnect();
    throw new Error('Campus database connection could not be established');
  }

  const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? 'http://localhost:3000')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  // Enable Phase 4 Auth/Admin routes only when SESSION_HMAC_KEY is explicitly configured.
  let phase4: Phase4Options | undefined;
  if (process.env.SESSION_HMAC_KEY) {
    const keyRing = loadKeyRingFromEnv(process.env);
    const secureCookies = process.env.NODE_ENV === 'production';
    const crossSiteCookies = secureCookies && allowedOrigins.some(
      o => !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o),
    );
    phase4 = {
      auth: createAuthService(createPgAuthRepository(db), keyRing),
      admin: createAdminService(createPgAdminRepository(db)),
      allowedOrigins,
      secureCookies,
      crossSiteCookies,
    };
  }

  const phase5Repo = createPgPhase5Repository(db);
  const outboxTailer = createOutboxTailer({ repo: phase5Repo, connectionString: url });
  const lifecycleWorker = createLifecycleWorker({ repo: phase5Repo });
  await outboxTailer.start();
  lifecycleWorker.start();
  const phase5: Phase5Options = {
    service: createPhase5Service(phase5Repo),
    outboxTailer,
  };
  const phase67: Phase67Options = {
    service: createPhase67Service(createPgPhase67Repository(db)),
  };

  const server = createApp(service, phase4, phase5, phase67, allowedOrigins).listen(port, '0.0.0.0', () => {
    console.log(JSON.stringify({ event: 'listening', port, phase4Enabled: Boolean(phase4), phase5Enabled: true, phase67Enabled: true }));
  });

  let closing = false;
  function close() {
    if (closing) return;
    closing = true;
    lifecycleWorker.stop();
    void outboxTailer.close();
    server.close(() => { void db.$disconnect(); });
  }
  process.on('SIGINT', close);
  process.on('SIGTERM', close);
}

main().catch(() => {
  console.error('Campus server could not start. Check the application configuration and database availability.');
  process.exitCode = 1;
});
