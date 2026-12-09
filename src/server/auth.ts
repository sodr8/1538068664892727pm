import crypto from 'node:crypto';
import type { User, UserRole } from '../types';

export interface StoredUser extends User {
  passwordHash?: string;
}

export interface SessionTokenPayload {
  sub: string;
  role: UserRole;
  scope?: 'api' | 'media';
  exp: number;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | undefined): boolean {
  if (!password || !storedHash) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const actualBuf = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function signSessionToken(user: Pick<User, 'id' | 'role'>): string {
  const payload: SessionTokenPayload = {
    sub: user.id,
    role: user.role,
    scope: 'api',
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function signMediaToken(userId: string): string {
  const payload = {
    sub: userId,
    scope: 'media' as const,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as SessionTokenPayload;
    if (
      typeof parsed.sub !== 'string' ||
      (parsed.role !== 'admin' && parsed.role !== 'listener') ||
      (parsed.scope !== undefined && parsed.scope !== 'api') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifyMediaToken(token: string | undefined): { sub: string } | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as { sub?: unknown; scope?: unknown; exp?: unknown };
    if (
      typeof parsed.sub !== 'string' ||
      parsed.scope !== 'media' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return { sub: parsed.sub };
  } catch {
    return null;
  }
}

export function sanitizeUser(user: StoredUser): User {
  const { passwordHash: _omitted, ...publicUser } = user;
  return publicUser;
}

export function resolveAdminEnvConfig(): {
  name: string;
  email: string;
  password: string;
} {
  const rawUser = process.env.ADMIN_USER?.trim() || 'admin';
  const rawEmail = process.env.ADMIN_EMAIL?.trim();
  const rawPassword = process.env.ADMIN_PASSWORD ?? '';

  const email = rawEmail
    ? rawEmail.toLowerCase()
    : rawUser.includes('@')
      ? rawUser.toLowerCase()
      : `${rawUser.toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'admin'}@pizzaschleppa.local`;

  return {
    name: rawUser,
    email,
    password: rawPassword,
  };
}
