// RELAY secret generator. Runs entirely on this device with WebCrypto; nothing is sent anywhere.
// Shared by /setup.html (browser) and scripts/setup-secrets.mjs (Node).
const b64url = (buf) => {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function passphrase(groups = 5, size = 5) {
  const out = [];
  for (let g = 0; g < groups; g++) {
    let w = '';
    const bytes = crypto.getRandomValues(new Uint8Array(size * 2));
    for (const b of bytes) {
      if (w.length === size) break;
      if (b < 248) w += ALPHABET[b % ALPHABET.length]; // rejection sampling, no modulo bias
    }
    out.push(w.padEnd(size, 'x'));
  }
  return out.join('-');
}

export async function hashPassphrase(pass, iterations = 20000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return `pbkdf2:${iterations}:${b64url(salt)}:${b64url(bits)}`;
}

export const token = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function vapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = await crypto.subtle.exportKey('raw', kp.publicKey);
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return { publicKey: b64url(raw), privateKey: jwk.d };
}

export async function generateAll() {
  const pass = passphrase();
  const vapid = await vapidKeys();
  return {
    passphrase: pass,
    OWNER_PASSPHRASE_HASH: await hashPassphrase(pass),
    INGEST_TOKEN: token(),
    ANSWER_TOKEN: token(),
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
  };
}
