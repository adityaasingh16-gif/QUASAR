import { getDummyPasswordHash, verifyPassword } from '../security/password';
import { createBoundedRateLimiter } from '../security/rate-limit';
import { isAdminRole, permissionsForRole, type AdminPermission, type AdminRole } from '../security/rbac';
import {
  candidateTokenDigests,
  generateOpaqueToken,
  hmacToken,
  safeEqualHex,
  SESSION_ABSOLUTE_SECONDS,
  SESSION_IDLE_SECONDS,
  type SessionKeyRing,
} from '../security/tokens';

export const LOGIN_LOCK_THRESHOLD = 5;
export const LOGIN_LOCK_MINUTES = 15;
export const LOGIN_RATE_LIMIT_MAX = 10;
export const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_RATE_LIMIT_MAX_BUCKETS = 5000;

export class AuthError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export interface LoginUserRecord {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  role: AdminRole;
  is_active: boolean;
  failed_login_count: number;
  locked_until: Date | null;
}

export interface SessionRecord {
  id: string;
  user_id: string;
  token_key_id: string;
  token_hmac_sha256: string;
  csrf_hmac_sha256: string;
  idle_expires_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  role: AdminRole;
  email: string;
  display_name: string;
  is_active: boolean;
}

export interface AuthenticatedAdmin {
  sessionId: string;
  userId: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  csrfHash: string;
  tokenKeyId: string;
  rotated?: {
    sessionToken: string;
    csrfToken: string;
    newSessionId: string;
  };
}

export interface AuthRepository {
  lookupLoginByEmail(email: string): Promise<LoginUserRecord | null>;
  recordLoginFailure(userId: string, threshold: number, lockMinutes: number): Promise<void>;
  createSession(input: {
    userId: string;
    keyId: string;
    tokenHmac: string;
    csrfHmac: string;
    idleSeconds: number;
    absSeconds: number;
  }): Promise<string>;
  findSessionByTokenHash(keyId: string, tokenHmac: string): Promise<SessionRecord | null>;
  touchSession(sessionId: string, idleSeconds: number): Promise<void>;
  revokeSession(sessionId: string): Promise<void>;
}

export interface LoginAttemptResult {
  sessionId: string;
  sessionToken: string;
  csrfToken: string;
  user: {
    id: string;
    email: string;
    displayName: string;
    role: AdminRole;
    permissions: AdminPermission[];
  };
}

export function createAuthService(
  repo: AuthRepository,
  keyRing: SessionKeyRing,
  opts: { now?: () => Date; maxRateLimitBuckets?: number } = {},
) {
  const nowFn = opts.now ?? (() => new Date());
  const rateLimiter = createBoundedRateLimiter({
    maxAttempts: LOGIN_RATE_LIMIT_MAX,
    windowMs: LOGIN_RATE_LIMIT_WINDOW_MS,
    maxEntries: opts.maxRateLimitBuckets ?? LOGIN_RATE_LIMIT_MAX_BUCKETS,
    now: () => nowFn().getTime(),
  });

  function checkRateLimit(bucketKey: string, nowMs: number) {
    if (!rateLimiter.consume(bucketKey, nowMs)) {
      throw new AuthError(429, 'RATE_LIMITED', 'Too many login attempts. Please try again later.');
    }
  }

  return {
    async login(emailRaw: string, password: string, clientKey = 'unknown'): Promise<LoginAttemptResult> {
      const now = nowFn();
      const email = emailRaw.trim().toLowerCase();
      checkRateLimit(`ip:${clientKey}`, now.getTime());
      checkRateLimit(`email:${email}`, now.getTime());

      if (!email || !password || email.length > 254 || password.length > 1024) {
        throw new AuthError(401, 'UNAUTHORIZED', 'Invalid credentials');
      }

      const user = await repo.lookupLoginByEmail(email);
      if (!user) {
        await verifyPassword(password, await getDummyPasswordHash());
        throw new AuthError(401, 'UNAUTHORIZED', 'Invalid credentials');
      }

      if (!user.is_active || !isAdminRole(user.role)) {
        await verifyPassword(password, await getDummyPasswordHash());
        throw new AuthError(401, 'UNAUTHORIZED', 'Invalid credentials');
      }

      if (user.locked_until && user.locked_until.getTime() > now.getTime()) {
        await verifyPassword(password, await getDummyPasswordHash());
        throw new AuthError(401, 'UNAUTHORIZED', 'Invalid credentials');
      }

      const ok = await verifyPassword(password, user.password_hash);
      if (!ok) {
        await repo.recordLoginFailure(user.id, LOGIN_LOCK_THRESHOLD, LOGIN_LOCK_MINUTES);
        throw new AuthError(401, 'UNAUTHORIZED', 'Invalid credentials');
      }

      const sessionToken = generateOpaqueToken();
      const csrfToken = generateOpaqueToken();
      const key = keyRing.keys[keyRing.currentKeyId];
      const tokenHmac = hmacToken(key, sessionToken);
      const csrfHmac = hmacToken(key, csrfToken);

      const sessionId = await repo.createSession({
        userId: user.id,
        keyId: keyRing.currentKeyId,
        tokenHmac,
        csrfHmac,
        idleSeconds: SESSION_IDLE_SECONDS,
        absSeconds: SESSION_ABSOLUTE_SECONDS,
      });

      return {
        sessionId,
        sessionToken,
        csrfToken,
        user: {
          id: user.id,
          email: user.email,
          displayName: user.display_name,
          role: user.role,
          permissions: permissionsForRole(user.role),
        },
      };
    },

    async authenticate(rawToken: string | undefined): Promise<AuthenticatedAdmin> {
      if (!rawToken || rawToken.length < 20 || rawToken.length > 200) {
        throw new AuthError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const now = nowFn();
      const candidates = candidateTokenDigests(keyRing, rawToken);
      let session: SessionRecord | null = null;
      for (const c of candidates) {
        const found = await repo.findSessionByTokenHash(c.keyId, c.hash);
        if (found && safeEqualHex(found.token_hmac_sha256, c.hash)) {
          session = found;
          break;
        }
      }
      if (!session) {
        throw new AuthError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      if (
        session.revoked_at !== null ||
        !session.is_active ||
        !isAdminRole(session.role) ||
        session.expires_at.getTime() <= now.getTime() ||
        session.idle_expires_at.getTime() <= now.getTime()
      ) {
        throw new AuthError(401, 'UNAUTHORIZED', 'Session expired or revoked');
      }

      // If authenticated using a previous HMAC key, atomically rotate to the current key.
      if (session.token_key_id !== keyRing.currentKeyId) {
        const newSessionToken = generateOpaqueToken();
        const newCsrfToken = generateOpaqueToken();
        const currentKey = keyRing.keys[keyRing.currentKeyId];
        const newTokenHmac = hmacToken(currentKey, newSessionToken);
        const newCsrfHmac = hmacToken(currentKey, newCsrfToken);
        await repo.revokeSession(session.id);
        const newSessionId = await repo.createSession({
          userId: session.user_id,
          keyId: keyRing.currentKeyId,
          tokenHmac: newTokenHmac,
          csrfHmac: newCsrfHmac,
          idleSeconds: SESSION_IDLE_SECONDS,
          absSeconds: SESSION_ABSOLUTE_SECONDS,
        });
        return {
          sessionId: newSessionId,
          userId: session.user_id,
          email: session.email,
          displayName: session.display_name,
          role: session.role,
          permissions: permissionsForRole(session.role),
          csrfHash: newCsrfHmac,
          tokenKeyId: keyRing.currentKeyId,
          rotated: {
            sessionToken: newSessionToken,
            csrfToken: newCsrfToken,
            newSessionId,
          },
        };
      }

      await repo.touchSession(session.id, SESSION_IDLE_SECONDS);
      return {
        sessionId: session.id,
        userId: session.user_id,
        email: session.email,
        displayName: session.display_name,
        role: session.role,
        permissions: permissionsForRole(session.role),
        csrfHash: session.csrf_hmac_sha256,
        tokenKeyId: session.token_key_id,
      };
    },

    verifyCsrfToken(session: AuthenticatedAdmin, headerToken: string | undefined): boolean {
      if (!headerToken || headerToken.length < 20 || headerToken.length > 200) return false;
      const key = keyRing.keys[session.tokenKeyId];
      if (!key) return false;
      return safeEqualHex(hmacToken(key, headerToken), session.csrfHash);
    },

    async logout(sessionId: string): Promise<void> {
      await repo.revokeSession(sessionId);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
