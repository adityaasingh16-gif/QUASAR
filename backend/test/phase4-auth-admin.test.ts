import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app';
import type { CampusService } from '../src/services/campus';
import {
  createAuthService,
  LOGIN_LOCK_THRESHOLD,
  LOGIN_RATE_LIMIT_MAX,
  type AuthRepository,
  type SessionRecord,
} from '../src/services/auth';
import { createAdminService, type AdminRepository, type AuditLogRow } from '../src/services/admin';
import { hashPassword, verifyPassword } from '../src/security/password';
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  generateOpaqueToken,
  hmacToken,
  parseCookies,
  SESSION_COOKIE_NAME,
  type SessionKeyRing,
} from '../src/security/tokens';
import type { AdminRole } from '../src/security/rbac';

const ALLOWED_ORIGIN = 'http://localhost:3000';
const CURRENT_KEY = 'current-session-hmac-key-at-least-32-chars-long-001';
const PREV_KEY = 'previous-session-hmac-key-at-least-32-chars-long-000';

function makeDummyCampusService(): CampusService {
  return {
    health: async () => ({ status: 'ok', db: 'connected' }),
    overview: async () => ({ id: 'campus', roomCount: 1, floorCount: 1, floors: [], highlights: null, announcements: null, facilityAvailability: null }),
    buildings: async () => [],
    building: async () => null,
    mapBundle: async () => null,
    floors: async () => [],
    floorGeometry: async () => null,
    rooms: async () => ({ items: [], page: 1, limit: 50, total: 0 }),
    roomFacets: async () => ({ categories: [] }),
    room: async () => ({ id: 'F0-012', no: '012', name: 'Administration', status: 'cross-checked' }),
    navigationGraph: async () => ({ nodes: [], edges: [] }),
    routeSnapshot: async () => ({ graph: { nodes: [], edges: [] }, rooms: [] }),
    unlocated: async () => [],
  } as unknown as CampusService;
}

async function createInMemoryPhase4(opts: { keyRing?: SessionKeyRing; nowRef?: { value: Date } } = {}) {
  const nowRef = opts.nowRef ?? { value: new Date('2026-12-20T12:00:00Z') };
  const keyRing: SessionKeyRing = opts.keyRing ?? {
    currentKeyId: 'k2',
    keys: { k2: CURRENT_KEY, k1: PREV_KEY },
  };

  const passwordHash = await hashPassword('StrongPass!2026#Admin');
  const users = new Map<string, {
    id: string; email: string; display_name: string; password_hash: string; role: AdminRole;
    is_active: boolean; failed_login_count: number; locked_until: Date | null;
    last_login_at: Date | null; version: number; created_at: Date; updated_at: Date;
  }>();
  const seedRoles: Array<[string, string, AdminRole]> = [
    ['u-super', 'super@quasar.test', 'super_admin'],
    ['u-editor', 'editor@quasar.test', 'campus_editor'],
    ['u-event', 'event@quasar.test', 'event_manager'],
    ['u-ops', 'ops@quasar.test', 'facilities_ops'],
    ['u-viewer', 'viewer@quasar.test', 'viewer'],
  ];
  for (const [id, email, role] of seedRoles) {
    users.set(id, {
      id, email, display_name: role, password_hash: passwordHash, role,
      is_active: true, failed_login_count: 0, locked_until: null, last_login_at: null,
      version: 1, created_at: nowRef.value, updated_at: nowRef.value,
    });
  }

  const sessions = new Map<string, SessionRecord>();
  const rooms = new Map<string, { id: string; name: string; availability: string; is_visitor_visible: boolean; status: string; note: string | null; version: number }>([
    ['F0-012', { id: 'F0-012', name: 'Administration', availability: 'open', is_visitor_visible: true, status: 'cross-checked', note: null, version: 1 }],
  ]);
  const revisions = new Map<string, number>([
    ['campus', 1], ['directory', 1], ['map', 1], ['navigation', 1],
    ['conditions', 1], ['events', 1], ['announcements', 1], ['identity', 1],
  ]);
  const auditLogs: AuditLogRow[] = [];
  const outbox: Array<{ id: number; domain: string; revision: number; entityId: string; action: string }> = [];
  const reviews: Array<{
    id: string; floor_id: string; variant: string; embedded_sha256: string; overlay_sha256: string;
    reviewer_admin_id: string; reviewed_at: Date; visual_result: string; corner_alignment: string;
    decision: string; rationale: string; evidence_ref: string;
  }> = [];

  const authRepo: AuthRepository = {
    async lookupLoginByEmail(email) {
      const u = Array.from(users.values()).find(x => x.email === email);
      return u ? { ...u } : null;
    },
    async recordLoginFailure(userId, threshold, lockMinutes) {
      const u = users.get(userId);
      if (!u) return;
      u.failed_login_count += 1;
      if (u.failed_login_count >= threshold) {
        u.locked_until = new Date(nowRef.value.getTime() + lockMinutes * 60_000);
      }
    },
    async createSession(input) {
      const u = users.get(input.userId)!;
      u.failed_login_count = 0;
      u.locked_until = null;
      u.last_login_at = nowRef.value;
      const id = randomUUID();
      sessions.set(id, {
        id,
        user_id: input.userId,
        token_key_id: input.keyId,
        token_hmac_sha256: input.tokenHmac,
        csrf_hmac_sha256: input.csrfHmac,
        idle_expires_at: new Date(nowRef.value.getTime() + input.idleSeconds * 1000),
        expires_at: new Date(nowRef.value.getTime() + input.absSeconds * 1000),
        revoked_at: null,
        role: u.role,
        email: u.email,
        display_name: u.display_name,
        is_active: u.is_active,
      });
      return id;
    },
    async findSessionByTokenHash(keyId, tokenHmac) {
      const s = Array.from(sessions.values()).find(
        x => x.token_key_id === keyId && x.token_hmac_sha256 === tokenHmac,
      );
      if (!s) return null;
      const u = users.get(s.user_id)!;
      return { ...s, role: u.role, is_active: u.is_active };
    },
    async touchSession(sessionId, idleSeconds) {
      const s = sessions.get(sessionId);
      if (!s || s.revoked_at) return;
      const next = new Date(Math.min(s.expires_at.getTime(), nowRef.value.getTime() + idleSeconds * 1000));
      s.idle_expires_at = next;
    },
    async revokeSession(sessionId) {
      const s = sessions.get(sessionId);
      if (s && !s.revoked_at) s.revoked_at = nowRef.value;
    },
  };

  function recordMutation(actor: string, domain: string, entityType: string, entityId: string, action: string, details: unknown) {
    const rev = (revisions.get(domain) ?? 1) + 1;
    revisions.set(domain, rev);
    auditLogs.unshift({
      id: String(auditLogs.length + 1),
      actor_admin_id: actor,
      domain,
      entity_type: entityType,
      entity_id: entityId,
      action,
      revision: String(rev),
      details,
      created_at: nowRef.value,
    });
    outbox.push({ id: outbox.length + 1, domain, revision: rev, entityId, action });
  }

  const adminRepo: AdminRepository = {
    async setRoomAvailability(actorId, roomId, expectedVersion, status) {
      const r = rooms.get(roomId);
      if (!r || r.version !== expectedVersion) throw Object.assign(new Error('stale'), { code: '40001' });
      r.availability = status;
      r.version += 1;
      recordMutation(actorId, 'directory', 'room', roomId, 'availability_changed', { availability: status, version: r.version });
      return r.version;
    },
    async updateRoomMetadata(actorId, roomId, expectedVersion, input) {
      const r = rooms.get(roomId);
      if (!r || r.version !== expectedVersion) throw Object.assign(new Error('stale'), { code: '40001' });
      r.name = input.name;
      r.is_visitor_visible = input.isVisitorVisible;
      r.status = input.status;
      r.note = input.note;
      r.version += 1;
      recordMutation(actorId, 'directory', 'room', roomId, 'metadata_updated', { ...input, version: r.version });
      return r.version;
    },
    async listAuditLogs(page, limit) {
      const start = (page - 1) * limit;
      return { items: auditLogs.slice(start, start + limit), total: auditLogs.length };
    },
    async listRevisions() {
      return Array.from(revisions.entries()).map(([domain, rev]) => ({ domain, revision: String(rev), updated_at: nowRef.value }));
    },
    async listAdminUsers() {
      return Array.from(users.values()).map(({ password_hash: _ph, ...pub }) => pub);
    },
    async updateAdminUserAccess(actorId, targetUserId, expectedVersion, input) {
      const u = users.get(targetUserId);
      if (!u || u.version !== expectedVersion) throw Object.assign(new Error('stale'), { code: '40001' });
      u.role = input.role;
      u.is_active = input.isActive;
      u.version += 1;
      for (const s of sessions.values()) {
        if (s.user_id === targetUserId && !s.revoked_at) s.revoked_at = nowRef.value;
      }
      recordMutation(actorId, 'identity', 'admin_user', targetUserId, 'access_updated', { ...input, version: u.version });
      return u.version;
    },
    async listFloorAssets() {
      return {
        variants: [{ floor_id: 'F0', variant: 'embedded_registered', asset_id: 'a'.repeat(64), source_name: 'campus.json' }],
        reviews,
        selections: [],
      };
    },
    async recordFloorAssetReview(actorId, input) {
      const id = randomUUID();
      reviews.push({
        id,
        floor_id: input.floorId,
        variant: input.variant,
        embedded_sha256: input.embeddedSha256,
        overlay_sha256: input.overlaySha256,
        reviewer_admin_id: actorId,
        reviewed_at: nowRef.value,
        visual_result: input.visualResult,
        corner_alignment: input.cornerAlignment,
        decision: input.decision,
        rationale: input.rationale,
        evidence_ref: input.evidenceRef,
      });
      recordMutation(actorId, 'map', 'floor_asset_review', id, 'review_recorded', { floorId: input.floorId, variant: input.variant, decision: input.decision });
      return id;
    },
  };

  const auth = createAuthService(authRepo, keyRing, { now: () => nowRef.value });
  const admin = createAdminService(adminRepo);
  const app = createApp(makeDummyCampusService(), {
    auth,
    admin,
    allowedOrigins: [ALLOWED_ORIGIN],
    secureCookies: true,
  });

  const server = app.listen(0);
  await new Promise<void>(resolve => server.once('listening', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  async function loginAs(email: string, password = 'StrongPass!2026#Admin') {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const setCookies = res.headers.getSetCookie();
    const cookieJar: Record<string, string> = {};
    for (const sc of setCookies) {
      Object.assign(cookieJar, parseCookies(sc.split(';')[0]));
    }
    const cookieHeader = Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; ');
    return { res, body: await res.json().catch(() => null), setCookies, cookieJar, cookieHeader };
  }

  return {
    baseUrl,
    users,
    sessions,
    rooms,
    revisions,
    auditLogs,
    outbox,
    nowRef,
    keyRing,
    loginAs,
    close: () => new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())),
  };
}

test('password hashing enforces minimum length and verifies in constant time', async () => {
  await assert.rejects(() => hashPassword('short'));
  const h = await hashPassword('StrongPass!2026#Admin');
  assert.ok(h.startsWith('$scrypt$N=16384,r=8,p=1$'));
  assert.equal(await verifyPassword('StrongPass!2026#Admin', h), true);
  assert.equal(await verifyPassword('WrongPass!2026#Admin1', h), false);
});

test('public read endpoints remain accessible without auth', async () => {
  const ctx = await createInMemoryPhase4();
  try {
    const health = await fetch(`${ctx.baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    const room = await fetch(`${ctx.baseUrl}/rooms/F0-012`);
    assert.equal(room.status, 200);
  } finally {
    await ctx.close();
  }
});

test('login stores only HMAC digests, sets Secure HttpOnly SameSite=Lax cookies, and never leaks secrets', async () => {
  const ctx = await createInMemoryPhase4();
  try {
    const login = await ctx.loginAs('super@quasar.test');
    assert.equal(login.res.status, 200);
    const rawSid = login.cookieJar[SESSION_COOKIE_NAME];
    const rawCsrf = login.cookieJar[CSRF_COOKIE_NAME];
    assert.ok(rawSid && rawCsrf);

    const sidHeader = login.setCookies.find(c => c.startsWith(`${SESSION_COOKIE_NAME}=`))!;
    assert.match(sidHeader, /HttpOnly/);
    assert.match(sidHeader, /SameSite=Lax/);
    assert.match(sidHeader, /Path=\/api\/v1/);
    assert.match(sidHeader, /Secure/);

    const serializedBody = JSON.stringify(login.body);
    assert.ok(!serializedBody.includes('password_hash'));
    assert.ok(!serializedBody.includes(rawSid));

    const stored = Array.from(ctx.sessions.values())[0];
    assert.notEqual(stored.token_hmac_sha256, rawSid);
    assert.equal(stored.token_hmac_sha256, hmacToken(CURRENT_KEY, rawSid));
    assert.equal(stored.csrf_hmac_sha256, hmacToken(CURRENT_KEY, rawCsrf));
  } finally {
    await ctx.close();
  }
});

test('account lockout after 5 failures and logout immediately revokes session', async () => {
  const ctx = await createInMemoryPhase4();
  try {
    for (let i = 0; i < LOGIN_LOCK_THRESHOLD; i++) {
      const fail = await ctx.loginAs('editor@quasar.test', 'wrong-password-12345');
      assert.equal(fail.res.status, 401);
      assert.equal(fail.body.error.message, 'Invalid credentials');
    }
    const lockedAttempt = await ctx.loginAs('editor@quasar.test');
    assert.equal(lockedAttempt.res.status, 401);
    assert.equal(lockedAttempt.body.error.message, 'Invalid credentials');

    // Super admin logs in, then logs out; session reuse must return 401.
    const adminLogin = await ctx.loginAs('super@quasar.test');
    assert.equal(adminLogin.res.status, 200);
    const logoutRes = await fetch(`${ctx.baseUrl}/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: ALLOWED_ORIGIN,
        Cookie: adminLogin.cookieHeader,
        [CSRF_HEADER_NAME]: adminLogin.cookieJar[CSRF_COOKIE_NAME],
      },
    });
    assert.equal(logoutRes.status, 204);

    const meAfterLogout = await fetch(`${ctx.baseUrl}/auth/me`, {
      headers: { Cookie: adminLogin.cookieHeader },
    });
    assert.equal(meAfterLogout.status, 401);
  } finally {
    await ctx.close();
  }
});

test('CSRF token and exact Origin enforcement block cross-site writes', async () => {
  const ctx = await createInMemoryPhase4();
  try {
    const login = await ctx.loginAs('ops@quasar.test');
    const url = `${ctx.baseUrl}/admin/rooms/F0-012/availability`;

    // Missing CSRF header -> 403
    const noCsrf = await fetch(url, {
      method: 'PATCH',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: login.cookieHeader, 'Content-Type': 'application/json', 'If-Match': '"1"' },
      body: JSON.stringify({ availability: 'maintenance' }),
    });
    assert.equal(noCsrf.status, 403);

    // Disallowed Origin -> 403
    const badOrigin = await fetch(url, {
      method: 'PATCH',
      headers: {
        Origin: 'https://evil.example',
        Cookie: login.cookieHeader,
        'Content-Type': 'application/json',
        'If-Match': '"1"',
        [CSRF_HEADER_NAME]: login.cookieJar[CSRF_COOKIE_NAME],
      },
      body: JSON.stringify({ availability: 'maintenance' }),
    });
    assert.equal(badOrigin.status, 403);

    // Valid Origin + CSRF + If-Match -> 200, writes audit + revision + outbox
    const ok = await fetch(url, {
      method: 'PATCH',
      headers: {
        Origin: ALLOWED_ORIGIN,
        Cookie: login.cookieHeader,
        'Content-Type': 'application/json',
        'If-Match': '"1"',
        [CSRF_HEADER_NAME]: login.cookieJar[CSRF_COOKIE_NAME],
      },
      body: JSON.stringify({ availability: 'maintenance', actor_admin_id: 'u-super' }),
    });
    assert.equal(ok.status, 200);
    assert.equal(ctx.rooms.get('F0-012')!.version, 2);
    assert.equal(ctx.auditLogs[0].actor_admin_id, 'u-ops'); // Ignores spoofed body actor
    assert.equal(ctx.revisions.get('directory'), 2);
    assert.equal(ctx.outbox.length, 1);

    // Stale If-Match -> 409 VERSION_CONFLICT
    const stale = await fetch(url, {
      method: 'PATCH',
      headers: {
        Origin: ALLOWED_ORIGIN,
        Cookie: login.cookieHeader,
        'Content-Type': 'application/json',
        'If-Match': '"1"',
        [CSRF_HEADER_NAME]: login.cookieJar[CSRF_COOKIE_NAME],
      },
      body: JSON.stringify({ availability: 'open' }),
    });
    assert.equal(stale.status, 409);
  } finally {
    await ctx.close();
  }
});

test('authoritative RBAC matrix enforced across all 5 roles', async () => {
  const ctx = await createInMemoryPhase4();
  try {
    const editor = await ctx.loginAs('editor@quasar.test');
    const ops = await ctx.loginAs('ops@quasar.test');
    const eventMgr = await ctx.loginAs('event@quasar.test');
    const viewer = await ctx.loginAs('viewer@quasar.test');
    const superAdmin = await ctx.loginAs('super@quasar.test');

    // facilities_ops cannot edit room metadata (403)
    const opsMeta = await fetch(`${ctx.baseUrl}/admin/rooms/F0-012`, {
      method: 'PATCH',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: ops.cookieHeader, 'Content-Type': 'application/json', 'If-Match': '"1"', [CSRF_HEADER_NAME]: ops.cookieJar[CSRF_COOKIE_NAME] },
      body: JSON.stringify({ name: 'Renamed', isVisitorVisible: true, status: 'cross-checked' }),
    });
    assert.equal(opsMeta.status, 403);

    // campus_editor cannot read audit logs (403) or update users (403)
    assert.equal((await fetch(`${ctx.baseUrl}/admin/audit-logs`, { headers: { Cookie: editor.cookieHeader } })).status, 403);
    assert.equal((await fetch(`${ctx.baseUrl}/admin/users`, { headers: { Cookie: editor.cookieHeader } })).status, 403);

    // event_manager cannot edit room availability (403)
    const evtAvail = await fetch(`${ctx.baseUrl}/admin/rooms/F0-012/availability`, {
      method: 'PATCH',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: eventMgr.cookieHeader, 'Content-Type': 'application/json', 'If-Match': '"1"', [CSRF_HEADER_NAME]: eventMgr.cookieJar[CSRF_COOKIE_NAME] },
      body: JSON.stringify({ availability: 'closed' }),
    });
    assert.equal(evtAvail.status, 403);

    // viewer can read audit logs (200) and floor assets (200) but cannot mutate (403)
    assert.equal((await fetch(`${ctx.baseUrl}/admin/audit-logs`, { headers: { Cookie: viewer.cookieHeader } })).status, 200);
    assert.equal((await fetch(`${ctx.baseUrl}/admin/floor-assets`, { headers: { Cookie: viewer.cookieHeader } })).status, 200);
    assert.equal((await fetch(`${ctx.baseUrl}/admin/rooms/F0-012/availability`, {
      method: 'PATCH',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: viewer.cookieHeader, 'Content-Type': 'application/json', 'If-Match': '"1"', [CSRF_HEADER_NAME]: viewer.cookieJar[CSRF_COOKIE_NAME] },
      body: JSON.stringify({ availability: 'closed' }),
    })).status, 403);

    // super_admin disabling a user revokes that user's active sessions immediately
    const disableRes = await fetch(`${ctx.baseUrl}/admin/users/u-viewer`, {
      method: 'PATCH',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: superAdmin.cookieHeader, 'Content-Type': 'application/json', 'If-Match': '"1"', [CSRF_HEADER_NAME]: superAdmin.cookieJar[CSRF_COOKIE_NAME] },
      body: JSON.stringify({ role: 'viewer', isActive: false }),
    });
    assert.equal(disableRes.status, 200);
    assert.equal((await fetch(`${ctx.baseUrl}/auth/me`, { headers: { Cookie: viewer.cookieHeader } })).status, 401);
  } finally {
    await ctx.close();
  }
});

test('previous-key session rotates to current key and revokes old session row', async () => {
  const ctx = await createInMemoryPhase4();
  try {
    const oldToken = generateOpaqueToken();
    const oldCsrf = generateOpaqueToken();
    const oldId = randomUUID();
    ctx.sessions.set(oldId, {
      id: oldId,
      user_id: 'u-super',
      token_key_id: 'k1',
      token_hmac_sha256: hmacToken(PREV_KEY, oldToken),
      csrf_hmac_sha256: hmacToken(PREV_KEY, oldCsrf),
      idle_expires_at: new Date(ctx.nowRef.value.getTime() + 1800_000),
      expires_at: new Date(ctx.nowRef.value.getTime() + 3600_000),
      revoked_at: null,
      role: 'super_admin',
      email: 'super@quasar.test',
      display_name: 'super_admin',
      is_active: true,
    });

    const res = await fetch(`${ctx.baseUrl}/auth/me`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${oldToken}` },
    });
    assert.equal(res.status, 200);
    assert.ok(ctx.sessions.get(oldId)!.revoked_at !== null);
    const setCookies = res.headers.getSetCookie();
    assert.ok(setCookies.some(c => c.startsWith(`${SESSION_COOKIE_NAME}=`)));
  } finally {
    await ctx.close();
  }
});

test('login rate limiter returns 429 after max attempts', async () => {
  const ctx = await createInMemoryPhase4();
  try {
    let lastStatus = 0;
    for (let i = 0; i < LOGIN_RATE_LIMIT_MAX + 1; i++) {
      const r = await ctx.loginAs(`missing-${i}@quasar.test`, 'wrong-password-12345');
      lastStatus = r.res.status;
    }
    assert.equal(lastStatus, 429);
  } finally {
    await ctx.close();
  }
});

test('floor asset review rejects approved decision without pass results and keeps selections unset', async () => {
  const ctx = await createInMemoryPhase4();
  try {
    const editor = await ctx.loginAs('editor@quasar.test');
    const bad = await fetch(`${ctx.baseUrl}/admin/floor-assets/reviews`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: editor.cookieHeader, 'Content-Type': 'application/json', [CSRF_HEADER_NAME]: editor.cookieJar[CSRF_COOKIE_NAME] },
      body: JSON.stringify({
        floorId: 'F0', variant: 'embedded_registered',
        embeddedSha256: 'a'.repeat(64), overlaySha256: 'b'.repeat(64),
        visualResult: 'fail', cornerAlignment: 'pass', decision: 'approved',
        rationale: 'bad attempt', evidenceRef: 'doc-1',
      }),
    });
    assert.equal(bad.status, 400);

    const good = await fetch(`${ctx.baseUrl}/admin/floor-assets/reviews`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: editor.cookieHeader, 'Content-Type': 'application/json', [CSRF_HEADER_NAME]: editor.cookieJar[CSRF_COOKIE_NAME] },
      body: JSON.stringify({
        floorId: 'F0', variant: 'embedded_registered',
        embeddedSha256: 'a'.repeat(64), overlaySha256: 'b'.repeat(64),
        visualResult: 'pass', cornerAlignment: 'pass', decision: 'rejected',
        rationale: 'needs higher check', evidenceRef: 'doc-2',
      }),
    });
    assert.equal(good.status, 201);
    assert.equal(ctx.revisions.get('map'), 2);
  } finally {
    await ctx.close();
  }
});

test('CSRF cookie uses Path=/, clears legacy Path=/api/v1, upgrades on /auth/me, and logout clears both paths', async () => {
  const ctx = await createInMemoryPhase4();
  try {
    const loginRes = await fetch(`${ctx.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'super@quasar.test', password: 'StrongPass!2026#Admin' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookies = loginRes.headers.getSetCookie();
    const sidCookie = setCookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) ?? '';
    const csrfRootCookie = setCookies.find((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`) && c.includes('Path=/;') && !c.includes('Max-Age=0')) ?? '';
    const csrfLegacyClear = setCookies.find((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`) && c.includes('Path=/api/v1') && c.includes('Max-Age=0')) ?? '';

    assert.ok(sidCookie.includes('HttpOnly') && sidCookie.includes('Path=/api/v1'), `Expected HttpOnly Path=/api/v1 session cookie, got ${sidCookie}`);
    assert.ok(csrfRootCookie && !csrfRootCookie.includes('HttpOnly'), `Expected JS-readable Path=/ CSRF cookie, got ${csrfRootCookie}`);
    assert.ok(csrfLegacyClear, 'Expected legacy Path=/api/v1 CSRF cookie to be cleared on login');

    const sidVal = sidCookie.split(';')[0];
    const csrfVal = csrfRootCookie.split(';')[0];
    const csrfToken = decodeURIComponent(csrfVal.slice(csrfVal.indexOf('=') + 1));

    // Existing valid session calling /auth/me with valid CSRF cookie re-issues Path=/ cookie & clears legacy
    const meRes = await fetch(`${ctx.baseUrl}/auth/me`, {
      headers: { Cookie: `${sidVal}; ${csrfVal}` },
    });
    assert.equal(meRes.status, 200);
    const meSetCookies = meRes.headers.getSetCookie();
    assert.ok(meSetCookies.some((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`) && c.includes('Path=/;') && !c.includes('Max-Age=0')));
    assert.ok(meSetCookies.some((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`) && c.includes('Path=/api/v1') && c.includes('Max-Age=0')));

    // Logout without CSRF token -> 403; with wrong CSRF token -> 403; with valid CSRF token -> 204
    const noCsrfLogout = await fetch(`${ctx.baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: `${sidVal}; ${csrfVal}` },
    });
    assert.equal(noCsrfLogout.status, 403);

    const badCsrfLogout = await fetch(`${ctx.baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: `${sidVal}; ${csrfVal}`, [CSRF_HEADER_NAME]: 'invalid-csrf-token-value' },
    });
    assert.equal(badCsrfLogout.status, 403);

    const okLogout = await fetch(`${ctx.baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, Cookie: `${sidVal}; ${csrfVal}`, [CSRF_HEADER_NAME]: csrfToken },
    });
    assert.equal(okLogout.status, 204);
    const logoutCookies = okLogout.headers.getSetCookie();
    assert.ok(logoutCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && c.includes('Path=/api/v1') && c.includes('Max-Age=0')));
    assert.ok(logoutCookies.some((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`) && c.includes('Path=/;') && c.includes('Max-Age=0')));
    assert.ok(logoutCookies.some((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`) && c.includes('Path=/api/v1') && c.includes('Max-Age=0')));
  } finally {
    await ctx.close();
  }
});
