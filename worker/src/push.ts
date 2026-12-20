// Web Push with VAPID (RFC 8292) and aes128gcm payload encryption (RFC 8291),
// implemented on WebCrypto so it runs in Workers without Node dependencies.
import type { Env } from './env.ts';
import { b64url, fromB64url, nowIso } from './http.ts';

const enc = new TextEncoder();
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** Encrypt a payload for one subscription. Returns the aes128gcm body. */
export async function encryptPayload(
  payload: Uint8Array, uaPublicB64: string, authSecretB64: string,
  fixed?: { asKeyPair: CryptoKeyPair; salt: Uint8Array },
): Promise<Uint8Array> {
  const uaPublic = fromB64url(uaPublicB64);
  const authSecret = fromB64url(authSecretB64);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new Error('invalid subscription keys');
  const asKeys = fixed?.asKeyPair ?? (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, asKeys.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const padded = concat(payload, new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, padded));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  return concat(header, asPublic, ciphertext);
}

async function vapidJwt(env: Env, audience: string): Promise<string> {
  const pub = fromB64url(env.VAPID_PUBLIC_KEY!);
  const jwk: JsonWebKey = {
    kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY!,
    x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), ext: true,
  };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64url(enc.encode(JSON.stringify({
    aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT ?? 'mailto:owner@example.invalid',
  })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`));
  return `${header}.${claims}.${b64url(sig)}`;
}

export const pushConfigured = (env: Env) => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

/** Allowed push services: Apple, Google, Mozilla, Microsoft. Anything else is refused. */
export function allowedPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname);
  } catch { return false; }
}

export interface PushMessage { title: string; body: string; url: string; tag: string }

/** Send to every stored subscription; prunes subscriptions the service says are gone. */
export async function sendPushToAll(env: Env, msg: PushMessage, fetchImpl: typeof fetch = fetch): Promise<{ sent: number; failed: number; pruned: number }> {
  if (!pushConfigured(env)) return { sent: 0, failed: 0, pruned: 0 };
  const subs = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions').all<{ endpoint: string; p256dh: string; auth: string }>();
  let sent = 0, failed = 0, pruned = 0;
  for (const s of subs.results) {
    try {
      const body = await encryptPayload(enc.encode(JSON.stringify(msg)), s.p256dh, s.auth);
      const jwt = await vapidJwt(env, new URL(s.endpoint).origin);
      const res = await fetchImpl(s.endpoint, {
        method: 'POST',
        headers: {
          'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream',
          ttl: '86400', urgency: 'normal', topic: msg.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32),
          authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
        },
        body,
      });
      if (res.status === 404 || res.status === 410) {
        await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(s.endpoint).run();
        pruned++;
      } else if (res.ok) {
        await env.DB.prepare('UPDATE push_subscriptions SET last_ok_at = ?2, fail_count = 0 WHERE endpoint = ?1').bind(s.endpoint, nowIso()).run();
        sent++;
      } else {
        await env.DB.prepare('UPDATE push_subscriptions SET fail_count = fail_count + 1 WHERE endpoint = ?1').bind(s.endpoint).run();
        failed++;
      }
    } catch {
      failed++;
    }
  }
  return { sent, failed, pruned };
}
