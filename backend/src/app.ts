import express, { type ErrorRequestHandler, type NextFunction, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { CampusService, RoomFilters } from './services/campus';
import { computeRoute, contentVersion, RouteError, type RouteRequest } from './services/route-engine';
import { AuthError, type AuthenticatedAdmin, type AuthService } from './services/auth';
import { AdminError, parseIfMatchVersion, type AdminService } from './services/admin';
import type { OutboxTailer, Phase5Service } from './services/events-conditions';
import type { Phase67Service } from './services/phase6-7';
import { createBoundedRateLimiter } from './security/rate-limit';
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  normalizeOrigin,
  parseCookies,
  serializeCookie,
  SESSION_ABSOLUTE_SECONDS,
  SESSION_COOKIE_NAME,
} from './security/tokens';

class RequestError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export interface Phase4Options {
  auth: AuthService;
  admin: AdminService;
  allowedOrigins: string[];
  secureCookies: boolean;
  crossSiteCookies?: boolean;
}

export interface Phase5Options {
  service: Phase5Service;
  outboxTailer?: OutboxTailer;
}

export const PUBLIC_WRITE_RATE_LIMIT_MAX = 60;
export const PUBLIC_WRITE_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const PUBLIC_WRITE_RATE_LIMIT_MAX_BUCKETS = 5000;

export interface Phase67Options {
  service: Phase67Service;
  publicWriteRateLimit?: {
    maxAttempts?: number;
    windowMs?: number;
    maxEntries?: number;
  };
}

function textQuery(req: Request, name: string): string | undefined {
  const value = req.query[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 200) {
    throw new RequestError(400, 'VALIDATION_ERROR', `Invalid ${name}`);
  }
  return value.trim() || undefined;
}

function integer(value: string | undefined, name: string, fallback: number, min: number, max: number) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) throw new RequestError(400, 'VALIDATION_ERROR', `Invalid ${name}`);
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new RequestError(400, 'VALIDATION_ERROR', `Invalid ${name}`);
  }
  return n;
}

function roomFilters(req: Request): RoomFilters {
  if (textQuery(req, 'availability') || textQuery(req, 'eventId') || textQuery(req, 'includeEvents') === 'true') {
    throw new RequestError(501, 'FEATURE_NOT_AVAILABLE', 'Operational and event data are not configured');
  }
  const includeEvents = textQuery(req, 'includeEvents');
  if (includeEvents && includeEvents !== 'false') throw new RequestError(400, 'VALIDATION_ERROR', 'Invalid includeEvents');
  const floor = textQuery(req, 'floor');
  const status = textQuery(req, 'status');
  if (status && !['cross-checked', 'drawing-only', 'conflict', 'surveyed'].includes(status)) {
    throw new RequestError(400, 'VALIDATION_ERROR', 'Invalid status');
  }
  return {
    q: textQuery(req, 'q'), category: textQuery(req, 'category'), wing: textQuery(req, 'wing'), status,
    floor: floor === undefined ? undefined : integer(floor, 'floor', 0, 0, 1000),
    page: integer(textQuery(req, 'page'), 'page', 1, 1, 1000000),
    limit: integer(textQuery(req, 'limit'), 'limit', 50, 1, 100),
  };
}

function setCsrfCookie(res: Response, csrfToken: string, secure: boolean, sameSite: 'Lax' | 'None' = 'Lax') {
  // Clear any legacy /api/v1-scoped CSRF cookie first to prevent stale duplicate cookies.
  res.append('Set-Cookie', serializeCookie(CSRF_COOKIE_NAME, '', {
    httpOnly: false, secure, sameSite, path: '/api/v1', maxAgeSeconds: 0,
  }));
  res.append('Set-Cookie', serializeCookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false, secure, sameSite, path: '/', maxAgeSeconds: SESSION_ABSOLUTE_SECONDS,
  }));
}

function setSessionCookies(res: Response, sessionToken: string, csrfToken: string, secure: boolean, sameSite: 'Lax' | 'None' = 'Lax') {
  res.append('Set-Cookie', serializeCookie(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true, secure, sameSite, path: '/api/v1', maxAgeSeconds: SESSION_ABSOLUTE_SECONDS,
  }));
  setCsrfCookie(res, csrfToken, secure, sameSite);
}

function clearSessionCookies(res: Response, secure: boolean, sameSite: 'Lax' | 'None' = 'Lax') {
  res.append('Set-Cookie', serializeCookie(SESSION_COOKIE_NAME, '', {
    httpOnly: true, secure, sameSite, path: '/api/v1', maxAgeSeconds: 0,
  }));
  res.append('Set-Cookie', serializeCookie(CSRF_COOKIE_NAME, '', {
    httpOnly: false, secure, sameSite, path: '/', maxAgeSeconds: 0,
  }));
  res.append('Set-Cookie', serializeCookie(CSRF_COOKIE_NAME, '', {
    httpOnly: false, secure, sameSite, path: '/api/v1', maxAgeSeconds: 0,
  }));
}

export function createApp(
  service: CampusService,
  phase4?: Phase4Options,
  phase5?: Phase5Options,
  phase67?: Phase67Options,
  corsAllowedOrigins?: string[],
) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.locals.correlationId = randomUUID();
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });

  const allowedOriginSet = new Set(
    [...(phase4?.allowedOrigins ?? []), ...(corsAllowedOrigins ?? [])]
      .map(o => normalizeOrigin(o))
      .filter((o): o is string => Boolean(o)),
  );

  // Exact-origin credentialed CORS (never wildcard `*` for authenticated routes).
  if (allowedOriginSet.size > 0) {
    app.use((req, res, next) => {
      const origin = normalizeOrigin(req.headers.origin);
      if (origin && allowedOriginSet.has(origin)) {
        res.set('Access-Control-Allow-Origin', origin);
        res.set('Access-Control-Allow-Credentials', 'true');
        res.set('Vary', 'Origin');
        res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.set('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token, If-Match');
        res.set('Access-Control-Expose-Headers', 'X-CSRF-Token');
        if (req.method === 'OPTIONS') {
          res.status(204).end();
          return;
        }
      }
      next();
    });
  }

  const router = express.Router();
  const read = (res: Response, value: unknown, domain: string) => {
    if (value === null) throw new RequestError(404, 'NOT_FOUND', 'Resource not found');
    const revision = contentVersion(value);
    const tag = `W/"${domain}-${revision}"`;
    res.set('ETag', tag);
    res.set('X-Campus-Revision', `${domain}-${revision}`);
    res.set('Cache-Control', 'no-cache');
    const validators = res.req.headers['if-none-match'];
    if (validators?.split(',').some(value => {
      const candidate = value.trim();
      return candidate === '*' || candidate.replace(/^W\//, '') === tag.replace(/^W\//, '');
    })) {
      res.status(304).end();
      return;
    }
    res.json(value);
  };

  // --- Public read-only campus routes (unchanged) ---
  router.get('/health', async (_req, res) => {
    try { res.json(await service.health()); }
    catch { throw new RequestError(503, 'UNAVAILABLE', 'Database is unavailable'); }
  });
  router.get('/campus/overview', async (_req, res) => read(res, await service.overview(), 'campus'));
  router.get('/buildings', async (_req, res) => read(res, await service.buildings(), 'buildings'));
  router.get('/buildings/:id', async (req, res) => read(res, await service.building(req.params.id), 'buildings'));
  router.get('/map/bundle', async (_req, res) => read(res, await service.mapBundle(), 'map'));
  router.get('/navigation/graph', async (_req, res) => read(res, await service.navigationGraph(), 'navigation'));
  router.get('/floors', async (_req, res) => read(res, await service.floors(), 'floors'));
  router.get('/floors/:level/geometry', async (req, res) => {
    const level = integer(req.params.level, 'level', 0, 0, 1000);
    read(res, await service.floorGeometry(level), 'map');
  });
  router.get('/rooms', async (req, res) => read(res, await service.rooms(roomFilters(req)), 'rooms'));
  router.get('/rooms/facets', async (_req, res) => read(res, await service.roomFacets(), 'rooms'));
  router.get('/rooms/:id', async (req, res) => read(res, await service.room(req.params.id), 'rooms'));
  router.get('/unlocated-spaces', async (_req, res) => read(res, await service.unlocated(), 'campus'));
  router.post('/routes/compute', express.json({ limit: '16kb' }), async (req, res) => {
    const body = req.body as Partial<RouteRequest> & { targetType?: string; eventId?: string } | undefined;
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        typeof body.fromNodeId !== 'string' || !body.fromNodeId || body.fromNodeId.length > 200 ||
        typeof body.toTargetId !== 'string' || !body.toTargetId || body.toTargetId.length > 200 ||
        typeof body.accessible !== 'boolean') {
      throw new RequestError(400, 'VALIDATION_ERROR', 'Invalid route request');
    }
    const targetType = body.targetType === undefined ? 'room' : body.targetType;
    if (targetType !== 'room' && targetType !== 'event_venue') {
      throw new RequestError(400, 'VALIDATION_ERROR', 'Invalid targetType');
    }
    if (!phase5 && (targetType !== 'room' || body.eventId !== undefined)) {
      throw new RequestError(501, 'FEATURE_NOT_AVAILABLE', 'Event routing is not available');
    }
    if (targetType === 'event_venue' && (typeof body.eventId !== 'string' || !body.eventId)) {
      throw new RequestError(400, 'VALIDATION_ERROR', 'eventId is required for event_venue routing');
    }
    const snapshot = await service.routeSnapshot();
    const overlay = phase5 ? await phase5.service.getRouteOverlay(typeof body.eventId === 'string' ? body.eventId : undefined) : undefined;
    res.json(computeRoute(snapshot.graph, snapshot.rooms, {
      fromNodeId: body.fromNodeId,
      toTargetId: body.toTargetId,
      accessible: body.accessible,
      targetType,
      eventId: typeof body.eventId === 'string' ? body.eventId : undefined,
    }, overlay));
  });

  // --- Phase 5 Public Events, Conditions, Announcements & SSE ---
  if (phase5) {
    const p5 = phase5.service;
    router.get('/events', async (req, res) => {
      res.json({ items: await p5.listEvents({ status: textQuery(req, 'status'), q: textQuery(req, 'q') }) });
    });

    router.get('/events/stream', async (req, res) => {
      res.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders?.();
      const tailer = phase5.outboxTailer;
      if (!tailer) {
        res.write(': live-stream-unavailable\n\n');
        res.end();
        return;
      }
      const cursor = (typeof req.headers['last-event-id'] === 'string' ? req.headers['last-event-id'] : undefined)
        ?? textQuery(req, 'lastEventId');
      const replay = await tailer.replaySince(cursor);
      if (replay.mode === 'reset') {
        res.write(`id: ${replay.lastEventId}\nevent: reset\ndata: ${JSON.stringify({ revisions: replay.revisions })}\n\n`);
      } else if (replay.mode === 'events') {
        for (const ev of replay.events) {
          res.write(`id: ${ev.id}\nevent: outbox\ndata: ${JSON.stringify(ev)}\n\n`);
        }
      } else {
        res.write(`: connected lastEventId=${replay.lastEventId}\n\n`);
      }

      const unsub = tailer.subscribe((ev) => {
        res.write(`id: ${ev.id}\nevent: outbox\ndata: ${JSON.stringify(ev)}\n\n`);
      });
      const keepalive = setInterval(() => {
        res.write(': keepalive\n\n');
      }, 25_000);
      keepalive.unref();

      req.on('close', () => {
        clearInterval(keepalive);
        unsub();
      });
    });

    router.get('/events/:id', async (req, res) => {
      const detail = await p5.getEventDetail(String(req.params.id));
      if (!detail) throw new RequestError(404, 'NOT_FOUND', 'Event not found');
      res.json(detail);
    });

    router.get('/conditions/active', async (req, res) => {
      res.json({ items: await p5.listActiveConditions(textQuery(req, 'eventId')) });
    });

    router.get('/announcements', async (req, res) => {
      const floorStr = textQuery(req, 'floor');
      const floor = floorStr === undefined ? undefined : integer(floorStr, 'floor', 0, 0, 100);
      res.json({ items: await p5.listActiveAnnouncements(floor, textQuery(req, 'eventId')) });
    });
  }

  // --- Phase 6 & 7 QR, Visitors, Research & Analytics ---
  if (phase67) {
    const p67 = phase67.service;
    const pubJson = express.json({ limit: '16kb' });
    const publicWriteLimiter = createBoundedRateLimiter({
      maxAttempts: phase67.publicWriteRateLimit?.maxAttempts ?? PUBLIC_WRITE_RATE_LIMIT_MAX,
      windowMs: phase67.publicWriteRateLimit?.windowMs ?? PUBLIC_WRITE_RATE_LIMIT_WINDOW_MS,
      maxEntries: phase67.publicWriteRateLimit?.maxEntries ?? PUBLIC_WRITE_RATE_LIMIT_MAX_BUCKETS,
    });
    const requirePublicWriteRateLimit = (req: Request, _res: Response, next: NextFunction) => {
      // Use socket remoteAddress directly so spoofed X-Forwarded-For headers cannot bypass limits.
      const clientIp = req.socket?.remoteAddress || req.ip || 'unknown';
      if (!publicWriteLimiter.consume(`pub:${clientIp}`)) {
        throw new RequestError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.');
      }
      next();
    };

    router.get('/qr/resolve/:code', async (req, res) => {
      const resolved = await p67.resolveQr(String(req.params.code));
      if (!resolved) throw new RequestError(404, 'NOT_FOUND', 'QR target not found');
      res.json(resolved);
    });

    router.get('/qr/identities', async (req, res) => {
      const limit = integer(textQuery(req, 'limit'), 'limit', 200, 1, 500);
      res.json({ items: await p67.listQrIdentities(limit) });
    });

    router.get('/visitors/profiles', async (_req, res) => {
      res.json({ items: await p67.listVisitorProfiles() });
    });

    router.post('/research/observations', requirePublicWriteRateLimit, pubJson, async (req, res) => {
      const b = (req.body ?? {}) as Record<string, unknown>;
      res.status(201).json(await p67.recordResearchObservation({
        participantType: String(b.participantType ?? ''),
        scenario: String(b.scenario ?? ''),
        outcome: String(b.outcome ?? ''),
        durationSeconds: typeof b.durationSeconds === 'number' ? b.durationSeconds : null,
        notes: String(b.notes ?? ''),
        floorLevel: typeof b.floorLevel === 'number' ? b.floorLevel : null,
      }));
    });

    router.post('/research/usability-tests', requirePublicWriteRateLimit, pubJson, async (req, res) => {
      const b = (req.body ?? {}) as Record<string, unknown>;
      res.status(201).json(await p67.recordUsabilityTestSession({
        personaSlug: String(b.personaSlug ?? ''),
        taskName: String(b.taskName ?? ''),
        success: Boolean(b.success),
        susScore: typeof b.susScore === 'number' ? b.susScore : null,
        feedback: typeof b.feedback === 'string' ? b.feedback : null,
      }));
    });

    router.post('/analytics/events', requirePublicWriteRateLimit, pubJson, async (req, res) => {
      const b = (req.body ?? {}) as Record<string, unknown>;
      res.status(202).json(await p67.recordAnalyticsEvent({
        eventName: String(b.eventName ?? ''),
        floorLevel: typeof b.floorLevel === 'number' ? b.floorLevel : null,
        targetType: typeof b.targetType === 'string' ? b.targetType : null,
        accessible: typeof b.accessible === 'boolean' ? b.accessible : null,
      }));
    });
  }

  // --- Phase 4 Authentication, CSRF, Origin & Admin routes ---
  if (phase4) {
    const { auth, admin, secureCookies, crossSiteCookies } = phase4;
    const cookieSameSite: 'Lax' | 'None' = secureCookies && crossSiteCookies ? 'None' : 'Lax';
    const jsonBody = express.json({ limit: '64kb' });

    const requireOrigin = (req: Request) => {
      const origin = normalizeOrigin(req.headers.origin) ?? normalizeOrigin(req.headers.referer);
      if (!origin || !allowedOriginSet.has(origin)) {
        throw new RequestError(403, 'FORBIDDEN', 'Origin not allowed');
      }
    };

    const requireSession = async (req: Request, res: Response, next: NextFunction) => {
      const cookies = parseCookies(req.headers.cookie);
      const session = await auth.authenticate(cookies[SESSION_COOKIE_NAME]);
      if (session.rotated) {
        setSessionCookies(res, session.rotated.sessionToken, session.rotated.csrfToken, secureCookies, cookieSameSite);
        res.set('X-CSRF-Token', session.rotated.csrfToken);
      }
      res.locals.adminSession = session;
      next();
    };

    const requireCsrf = (req: Request, res: Response, next: NextFunction) => {
      requireOrigin(req);
      const session = res.locals.adminSession as AuthenticatedAdmin;
      const header = req.headers[CSRF_HEADER_NAME];
      const headerToken = typeof header === 'string' ? header : undefined;
      if (!auth.verifyCsrfToken(session, headerToken)) {
        throw new RequestError(403, 'FORBIDDEN', 'Invalid CSRF token');
      }
      next();
    };

    const getSession = (res: Response) => res.locals.adminSession as AuthenticatedAdmin;

    router.post('/auth/login', jsonBody, async (req, res) => {
      const body = req.body as { email?: unknown; password?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body) ||
          typeof body.email !== 'string' || typeof body.password !== 'string') {
        throw new RequestError(400, 'VALIDATION_ERROR', 'Email and password are required');
      }
      const clientKey = req.ip || 'unknown';
      const result = await auth.login(body.email, body.password, clientKey);
      setSessionCookies(res, result.sessionToken, result.csrfToken, secureCookies, cookieSameSite);
      res.set('X-CSRF-Token', result.csrfToken);
      res.json({ user: result.user });
    });

    router.post('/auth/logout', requireSession, requireCsrf, async (_req, res) => {
      await auth.logout(getSession(res).sessionId);
      clearSessionCookies(res, secureCookies, cookieSameSite);
      res.status(204).end();
    });

    router.get('/auth/me', requireSession, (req, res) => {
      const s = getSession(res);
      if (!s.rotated) {
        const cookies = parseCookies(req.headers.cookie);
        const existingCsrf = cookies[CSRF_COOKIE_NAME];
        if (existingCsrf && auth.verifyCsrfToken(s, existingCsrf)) {
          setCsrfCookie(res, existingCsrf, secureCookies, cookieSameSite);
          res.set('X-CSRF-Token', existingCsrf);
        }
      }
      res.json({
        user: {
          id: s.userId,
          email: s.email,
          displayName: s.displayName,
          role: s.role,
          permissions: s.permissions,
        },
      });
    });

    router.patch('/admin/rooms/:id/availability', requireSession, requireCsrf, jsonBody, async (req, res) => {
      const expectedVersion = parseIfMatchVersion(req.headers['if-match']);
      const body = req.body as { availability?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.availability !== 'string') {
        throw new RequestError(400, 'VALIDATION_ERROR', 'availability is required');
      }
      const roomId = String(req.params.id);
      res.json(await admin.setRoomAvailability(getSession(res), roomId, expectedVersion, body.availability));
    });

    router.patch('/admin/rooms/:id', requireSession, requireCsrf, jsonBody, async (req, res) => {
      const expectedVersion = parseIfMatchVersion(req.headers['if-match']);
      const body = req.body as {
        name?: unknown; isVisitorVisible?: unknown; status?: unknown; note?: unknown;
      } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new RequestError(400, 'VALIDATION_ERROR', 'Invalid room metadata payload');
      }
      const roomId = String(req.params.id);
      res.json(await admin.updateRoomMetadata(getSession(res), roomId, expectedVersion, {
        name: body.name as string,
        isVisitorVisible: body.isVisitorVisible as boolean,
        status: body.status as string,
        note: body.note === undefined ? null : (body.note as string | null),
      }));
    });

    router.get('/admin/audit-logs', requireSession, async (req, res) => {
      const page = integer(textQuery(req, 'page'), 'page', 1, 1, 1000000);
      const limit = integer(textQuery(req, 'limit'), 'limit', 50, 1, 100);
      res.json(await admin.listAuditLogs(getSession(res), page, limit));
    });

    router.get('/admin/revisions', requireSession, async (_req, res) => {
      res.json(await admin.listRevisions(getSession(res)));
    });

    router.get('/admin/users', requireSession, async (_req, res) => {
      res.json(await admin.listAdminUsers(getSession(res)));
    });

    router.patch('/admin/users/:id', requireSession, requireCsrf, jsonBody, async (req, res) => {
      const expectedVersion = parseIfMatchVersion(req.headers['if-match']);
      const body = req.body as { role?: unknown; isActive?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new RequestError(400, 'VALIDATION_ERROR', 'Invalid user update payload');
      }
      const targetUserId = String(req.params.id);
      res.json(await admin.updateAdminUserAccess(getSession(res), targetUserId, expectedVersion, {
        role: body.role as string,
        isActive: body.isActive as boolean,
      }));
    });

    router.get('/admin/floor-assets', requireSession, async (_req, res) => {
      res.json(await admin.listFloorAssets(getSession(res)));
    });

    router.post('/admin/floor-assets/reviews', requireSession, requireCsrf, jsonBody, async (req, res) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new RequestError(400, 'VALIDATION_ERROR', 'Invalid review payload');
      }
      const created = await admin.recordFloorAssetReview(getSession(res), {
        floorId: String(body.floorId ?? ''),
        variant: String(body.variant ?? ''),
        embeddedSha256: String(body.embeddedSha256 ?? ''),
        overlaySha256: String(body.overlaySha256 ?? ''),
        visualResult: String(body.visualResult ?? ''),
        cornerAlignment: String(body.cornerAlignment ?? ''),
        decision: String(body.decision ?? ''),
        rationale: String(body.rationale ?? ''),
        evidenceRef: String(body.evidenceRef ?? ''),
      });
      res.status(201).json(created);
    });

    if (phase5) {
      const p5 = phase5.service;
      router.post('/admin/events', requireSession, requireCsrf, jsonBody, async (req, res) => {
        const b = (req.body ?? {}) as Record<string, unknown>;
        const created = await p5.createEvent(getSession(res), {
          id: typeof b.id === 'string' ? b.id : undefined,
          title: String(b.title ?? ''),
          description: typeof b.description === 'string' ? b.description : null,
          ownerAdminId: typeof b.ownerAdminId === 'string' ? b.ownerAdminId : null,
          startsAt: String(b.startsAt ?? ''),
          endsAt: String(b.endsAt ?? ''),
        });
        res.status(201).json(created);
      });

      router.patch('/admin/events/:id/status', requireSession, requireCsrf, jsonBody, async (req, res) => {
        const expectedVersion = parseIfMatchVersion(req.headers['if-match']);
        const b = (req.body ?? {}) as Record<string, unknown>;
        res.json(await p5.updateEventStatus(getSession(res), String(req.params.id), expectedVersion, String(b.status ?? '')));
      });

      router.post('/admin/events/:id/managers', requireSession, requireCsrf, jsonBody, async (req, res) => {
        const b = (req.body ?? {}) as Record<string, unknown>;
        res.json(await p5.assignEventManager(getSession(res), String(req.params.id), String(b.managerAdminId ?? ''), b.active !== false));
      });

      router.post('/admin/events/:id/venues', requireSession, requireCsrf, jsonBody, async (req, res) => {
        const b = (req.body ?? {}) as Record<string, unknown>;
        const created = await p5.upsertEventVenue(getSession(res), String(req.params.id), {
          id: typeof b.id === 'string' ? b.id : undefined,
          buildingId: typeof b.buildingId === 'string' ? b.buildingId : undefined,
          floorId: String(b.floorId ?? ''),
          floorLevel: Number(b.floorLevel),
          name: String(b.name ?? ''),
          category: typeof b.category === 'string' ? b.category : undefined,
          description: typeof b.description === 'string' ? b.description : null,
          roomId: typeof b.roomId === 'string' ? b.roomId : null,
          nodeId: typeof b.nodeId === 'string' ? b.nodeId : null,
          x: typeof b.x === 'number' ? b.x : null,
          z: typeof b.z === 'number' ? b.z : null,
        });
        res.status(201).json(created);
      });

      router.post('/admin/events/:id/edges', requireSession, requireCsrf, jsonBody, async (req, res) => {
        const b = (req.body ?? {}) as Record<string, unknown>;
        const created = await p5.createEventEdge(getSession(res), String(req.params.id), {
          id: typeof b.id === 'string' ? b.id : undefined,
          aKind: b.aKind as 'permanent' | 'event',
          aId: String(b.aId ?? ''),
          bKind: b.bKind as 'permanent' | 'event',
          bId: String(b.bId ?? ''),
          distanceM: Number(b.distanceM),
          viaJson: b.viaJson ?? null,
        });
        res.status(201).json(created);
      });

      router.get('/admin/conditions', requireSession, async (_req, res) => {
        res.json({ items: await p5.listAdminConditions(getSession(res)) });
      });

      router.post('/admin/conditions', requireSession, requireCsrf, jsonBody, async (req, res) => {
        const b = (req.body ?? {}) as Record<string, unknown>;
        const created = await p5.createTemporaryCondition(getSession(res), {
          id: typeof b.id === 'string' ? b.id : undefined,
          eventId: typeof b.eventId === 'string' ? b.eventId : null,
          conditionType: String(b.conditionType ?? ''),
          roomId: typeof b.roomId === 'string' ? b.roomId : null,
          edgeId: typeof b.edgeId === 'string' ? b.edgeId : null,
          nodeId: typeof b.nodeId === 'string' ? b.nodeId : null,
          coreId: typeof b.coreId === 'string' ? b.coreId : null,
          eventNodeId: typeof b.eventNodeId === 'string' ? b.eventNodeId : null,
          eventEdgeId: typeof b.eventEdgeId === 'string' ? b.eventEdgeId : null,
          title: String(b.title ?? ''),
          reason: typeof b.reason === 'string' ? b.reason : null,
          effectiveStart: String(b.effectiveStart ?? ''),
          effectiveEnd: String(b.effectiveEnd ?? ''),
        });
        res.status(201).json(created);
      });

      router.patch('/admin/conditions/:id/cancel', requireSession, requireCsrf, async (req, res) => {
        const expectedVersion = parseIfMatchVersion(req.headers['if-match']);
        res.json(await p5.cancelTemporaryCondition(getSession(res), String(req.params.id), expectedVersion));
      });

      router.get('/admin/announcements', requireSession, async (_req, res) => {
        res.json({ items: await p5.listAdminAnnouncements(getSession(res)) });
      });

      router.post('/admin/announcements', requireSession, requireCsrf, jsonBody, async (req, res) => {
        const b = (req.body ?? {}) as Record<string, unknown>;
        const created = await p5.createAnnouncement(getSession(res), {
          id: typeof b.id === 'string' ? b.id : undefined,
          title: String(b.title ?? ''),
          body: String(b.body ?? ''),
          severity: typeof b.severity === 'string' ? b.severity : 'info',
          floorLevel: typeof b.floorLevel === 'number' ? b.floorLevel : null,
          eventId: typeof b.eventId === 'string' ? b.eventId : null,
          effectiveStart: String(b.effectiveStart ?? ''),
          effectiveEnd: String(b.effectiveEnd ?? ''),
        });
        res.status(201).json(created);
      });

      router.patch('/admin/announcements/:id/cancel', requireSession, requireCsrf, async (req, res) => {
        const expectedVersion = parseIfMatchVersion(req.headers['if-match']);
        res.json(await p5.cancelAnnouncement(getSession(res), String(req.params.id), expectedVersion));
      });
    }

    if (phase67) {
      const p67 = phase67.service;
      router.post('/admin/qr', requireSession, requireCsrf, jsonBody, async (req, res) => {
        const b = (req.body ?? {}) as Record<string, unknown>;
        res.status(201).json(await p67.upsertQrIdentity(getSession(res), {
          id: typeof b.id === 'string' ? b.id : undefined,
          code: String(b.code ?? ''),
          label: String(b.label ?? ''),
          targetType: String(b.targetType ?? ''),
          roomId: typeof b.roomId === 'string' ? b.roomId : null,
          entranceNodeId: typeof b.entranceNodeId === 'string' ? b.entranceNodeId : null,
          eventVenueId: typeof b.eventVenueId === 'string' ? b.eventVenueId : null,
          customPath: typeof b.customPath === 'string' ? b.customPath : null,
        }));
      });

      router.get('/admin/analytics/summary', requireSession, async (_req, res) => {
        res.json(await p67.getAnalyticsSummary(getSession(res)));
      });
    }
  }

  app.use('/api/v1', router);
  app.use(() => { throw new RequestError(404, 'NOT_FOUND', 'Resource not found'); });
  const sanitizeDiagnostic = (text: string): string =>
    text
      .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]')
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
      .replace(/((?:password|secret|token|hmac|cookie|authorization|session_hmac_key)\s*[=:]\s*)[^\s,;'"`]+/gi, '$1[REDACTED]');

  const errors: ErrorRequestHandler = (error, req, res, _next) => {
    const known = error instanceof RequestError || error instanceof RouteError
      || error instanceof AuthError || error instanceof AdminError;
    const malformed = !known && error instanceof SyntaxError && (error as SyntaxError & { status?: number }).status === 400;
    const status = known ? error.status : malformed ? 400 : 500;
    if (status === 500) {
      try {
        const isProd = process.env.NODE_ENV === 'production';
        const rawPath = (req.originalUrl || req.url || '/').split('?')[0];
        const rawMsg = error instanceof Error ? error.message : String(error);
        const rawStack = !isProd && error instanceof Error && error.stack ? error.stack : undefined;
        console.error(JSON.stringify({
          event: 'http_internal_error',
          timestamp: new Date().toISOString(),
          correlationId: res.locals.correlationId ?? null,
          method: req.method,
          path: rawPath,
          errorName: error instanceof Error ? error.name : typeof error,
          message: sanitizeDiagnostic(rawMsg),
          ...(rawStack ? { stack: sanitizeDiagnostic(rawStack) } : {}),
        }));
      } catch {
        // Diagnostic logging must never crash the error handler.
      }
    }
    res.status(status).json({ error: {
      code: known ? error.code : malformed ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR',
      message: known ? error.message : malformed ? 'Invalid JSON' : 'Request could not be completed',
      correlationId: res.locals.correlationId, details: [],
    } });
  };
  app.use(errors);
  return app;
}
