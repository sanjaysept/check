// Round trip: encrypt as the Worker does (RFC 8291 aes128gcm), decrypt as a browser push service would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encryptPayload, allowedPushEndpoint } from '../../worker/src/push.ts';
import { b64url } from '../../worker/src/http.ts';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
async function hkdf(salt, ikm, info, len) {
  const key = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

test('encryptPayload output decrypts with the subscriber keys', async () => {
  const ua = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const uaPub = new Uint8Array(await subtle.exportKey('raw', ua.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const body = await encryptPayload(enc.encode('{"title":"RELAY"}'), b64url(uaPub), b64url(auth));
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset).getUint32(16);
  assert.equal(rs, 4096);
  const idlen = body[20];
  const asPub = body.slice(21, 21 + idlen);
  const ct = body.slice(21 + idlen);
  const asKey = await subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ct));
  assert.equal(plain[plain.length - 1], 2);
  assert.equal(new TextDecoder().decode(plain.slice(0, -1)), '{"title":"RELAY"}');
});

test('only known push services are accepted', () => {
  assert.ok(allowedPushEndpoint('https://web.push.apple.com/QGx'));
  assert.ok(allowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'));
  assert.ok(!allowedPushEndpoint('https://evil.example.com/push'));
  assert.ok(!allowedPushEndpoint('http://web.push.apple.com/x'));
});
