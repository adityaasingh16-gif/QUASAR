import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

function scryptAsync(password: string, salt: Buffer, keylen: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 32;
const SALT_BYTES = 16;

export const MIN_PASSWORD_LENGTH = 14;

/**
 * Hashes a password with Node's built-in memory-hard scrypt KDF into a
 * self-describing string: `$scrypt$N=16384,r=8,p=1$<salt_hex>$<hash_hex>`.
 */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  const salt = randomBytes(SALT_BYTES);
  const derived = await scryptAsync(password, salt, KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `$scrypt$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/**
 * Verifies a password against a stored scrypt hash using constant-time comparison.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 5 || parts[1] !== 'scrypt') return false;
  const params = parts[2].split(',');
  const paramMap = new Map<string, number>();
  for (const item of params) {
    const [k, v] = item.split('=');
    const num = Number(v);
    if (!k || !Number.isInteger(num) || num <= 0) return false;
    paramMap.set(k, num);
  }
  const N = paramMap.get('N');
  const r = paramMap.get('r');
  const p = paramMap.get('p');
  if (!N || !r || !p) return false;
  if (!/^[0-9a-f]+$/i.test(parts[3]) || !/^[0-9a-f]+$/i.test(parts[4])) return false;
  const salt = Buffer.from(parts[3], 'hex');
  const expected = Buffer.from(parts[4], 'hex');
  if (salt.length < 8 || expected.length < 16) return false;
  try {
    const derived = await scryptAsync(password, salt, expected.length, { N, r, p });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

let cachedDummyHash: string | null = null;

/**
 * Returns a valid scrypt hash used to equalize login latency when an email is unknown.
 */
export async function getDummyPasswordHash(): Promise<string> {
  if (!cachedDummyHash) {
    cachedDummyHash = await hashPassword('quasar-dummy-verification-password-000');
  }
  return cachedDummyHash;
}
