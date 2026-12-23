import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'quasar_sid';
export const CSRF_COOKIE_NAME = 'quasar_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export const SESSION_IDLE_SECONDS = 30 * 60; // 30 minutes
export const SESSION_ABSOLUTE_SECONDS = 12 * 60 * 60; // 12 hours

export interface SessionKeyRing {
  currentKeyId: string;
  keys: Record<string, string>;
}

/**
 * Generates a 256-bit cryptographically random opaque token encoded as base64url.
 */
export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Computes a lowercase hex HMAC-SHA256 digest of a bearer or CSRF token.
 */
export function hmacToken(key: string, token: string): string {
  return createHmac('sha256', key).update(token, 'utf8').digest('hex');
}

/**
 * Constant-time comparison for equal-length hex digests.
 */
export function safeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export function candidateTokenDigests(keyRing: SessionKeyRing, rawToken: string): Array<{ keyId: string; hash: string }> {
  const candidates: Array<{ keyId: string; hash: string }> = [];
  for (const [keyId, key] of Object.entries(keyRing.keys)) {
    candidates.push({ keyId, hash: hmacToken(key, rawToken) });
  }
  return candidates;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    const rawVal = pair.slice(idx + 1).trim();
    if (!name) continue;
    try {
      out[name] = decodeURIComponent(rawVal);
    } catch {
      out[name] = rawVal;
    }
  }
  return out;
}

export interface CookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'Lax' | 'Strict' | 'None';
  path: string;
  maxAgeSeconds: number;
}

export function serializeCookie(name: string, value: string, opts: CookieOptions): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${opts.path}`,
    `SameSite=${opts.sameSite}`,
    `Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`,
  ];
  if (opts.httpOnly) parts.push('HttpOnly');
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

export function normalizeOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function loadKeyRingFromEnv(env: NodeJS.ProcessEnv = process.env): SessionKeyRing {
  const currentKeyId = env.SESSION_KEY_ID?.trim() || 'k1';
  const currentKey = env.SESSION_HMAC_KEY;
  if (!currentKey || currentKey.length < 32) {
    throw new Error('SESSION_HMAC_KEY must be set and at least 32 characters');
  }
  const keys: Record<string, string> = { [currentKeyId]: currentKey };
  const prevKeyId = env.SESSION_PREV_KEY_ID?.trim();
  const prevKey = env.SESSION_PREV_HMAC_KEY;
  if (prevKeyId && prevKey && prevKey.length >= 32) {
    keys[prevKeyId] = prevKey;
  }
  return { currentKeyId, keys };
}
