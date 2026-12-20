// Owner authentication: one passphrase, verified with PBKDF2-SHA256, issues an
// HttpOnly SameSite=Strict session cookie. Only a hash of the session token is stored.
import type { Env } from './env.ts';
import { HttpError, b64url, fromB64url, nowIso, randomToken, safeEqual } from './http.ts';
import { sha256Hex } from '../../shared/feeds.ts';

const COOKIE = 'relay_session';

export async function pbkdf2(passphrase: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return b64url(bits);
}

export async function verifyPassphrase(env: Env, passphrase: string): Promise<boolean> {
  const stored = env.OWNER_PASSPHRASE_HASH;
  if (!stored) throw new HttpError(503, 'not_configured', 'Owner passphrase is not configured on the server.');
  // Accept ':' (current) and '$' (older) separators; '$' can be mangled by .env variable expansion.
  const [scheme, iterStr, saltB64, hashB64] = stored.split(/[:$]/);
  const iterations = Number(iterStr);
  if (scheme !== 'pbkdf2' || !saltB64 || !hashB64 || !(iterations >= 10_000 && iterations <= 100_000)) {
    throw new HttpError(503, 'not_configured', 'OWNER_PASSPHRASE_HASH has an invalid format.');
  }
  const candidate = await pbkdf2(passphrase, fromB64url(saltB64), iterations);
  return safeEqual(candidate, hashB64);
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

export async function createSession(env: Env, req: Request): Promise<string> {
  const token = randomToken(32);
  const days = Math.min(90, Math.max(1, Number(env.SESSION_DAYS ?? '30')));
  const expires = new Date(Date.now() + days * 86400_000);
  await env.DB.prepare('INSERT INTO sessions (token_hash, created_at, expires_at, user_agent) VALUES (?1, ?2, ?3, ?4)')
    .bind(await sha256Hex(token), nowIso(), expires.toISOString(), (req.headers.get('user-agent') ?? '').slice(0, 200))
    .run();
  const secure = new URL(req.url).protocol === 'https:' || new URL(req.url).hostname === 'localhost' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${days * 86400}${secure}`;
}

export async function destroySession(env: Env, req: Request): Promise<string> {
  const token = readCookie(req, COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(await sha256Hex(token)).run();
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

export async function isOwner(env: Env, req: Request): Promise<boolean> {
  const token = readCookie(req, COOKIE);
  if (!token || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return false;
  const row = await env.DB.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?1').bind(await sha256Hex(token)).first<{ expires_at: string }>();
  return !!row && row.expires_at > nowIso();
}

/** Owner-only guard. State-changing requests must also carry X-Relay: 1 and a same-origin Origin. */
export async function requireOwner(env: Env, req: Request): Promise<void> {
  if (!(await isOwner(env, req))) throw new HttpError(401, 'unauthorized', 'Sign in to RELAY.');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (req.headers.get('x-relay') !== '1') throw new HttpError(403, 'csrf', 'Missing X-Relay header.');
    const origin = req.headers.get('origin');
    if (origin && origin !== new URL(req.url).origin) throw new HttpError(403, 'csrf', 'Cross-origin request refused.');
  }
}

/** Machine endpoints: constant-time bearer check against one configured token. */
export function requireToken(provided: string | null, expected: string | undefined, name: string): void {
  if (!expected || expected.length < 32) throw new HttpError(503, 'not_configured', `${name} is not configured.`);
  if (!provided || !safeEqual(provided, expected)) throw new HttpError(401, 'unauthorized');
}
