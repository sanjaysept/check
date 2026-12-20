// RELAY API integration tests. Starts its own Worker (wrangler dev, local D1 in a temp dir),
// a mock feed server and a mock Claude task trigger, then exercises the real HTTP API.
//   node tests/api/run.mjs
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { generateAll } from '../../public/setup/gen.js';

const PORT = 8788, MOCK = 8790;
const BASE = `http://127.0.0.1:${PORT}`;
const M = `http://127.0.0.1:${MOCK}`;
const dir = mkdtempSync(join(tmpdir(), 'relay-api-'));
const secrets = await generateAll();
writeFileSync(join(dir, '.env'), [
  // Single quotes: the hash contains '$', which .env parsing would otherwise expand.
  `OWNER_PASSPHRASE_HASH='${secrets.OWNER_PASSPHRASE_HASH}'`, `INGEST_TOKEN=${secrets.INGEST_TOKEN}`, `ANSWER_TOKEN=${secrets.ANSWER_TOKEN}`,
  `VAPID_PUBLIC_KEY=${secrets.VAPID_PUBLIC_KEY}`, `VAPID_PRIVATE_KEY=${secrets.VAPID_PRIVATE_KEY}`,
  'ALLOW_LOCAL_FEEDS=true', 'ALLOW_LOCAL_ROUTINE=true', 'COLLECT_BUILTIN_SOURCES=false',
  `ROUTINE_FIRE_URL=${M}/v1/claude_code/routines/trig_test01/fire`, 'ROUTINE_FIRE_TOKEN=test-fire-token-not-real',
].join('\n') + '\n');

/* ---------- mock server: feeds + task trigger ---------- */
const fired = [];
let fireMode = 'ok';
let feedHits = {};
const today = new Date().toUTCString();
const rss = (items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Mock</title>${items.map((i) =>
  `<item><title>${i.t}</title><link>${i.u}</link><guid>${i.g}</guid><pubDate>${today}</pubDate><description>${i.d ?? ''}</description></item>`).join('')}</channel></rss>`;
const mock = createServer(async (req, res) => {
  feedHits[req.url] = (feedHits[req.url] ?? 0) + 1;
  if (req.url === '/feed-ok.xml') {
    res.writeHead(200, { 'content-type': 'application/rss+xml', etag: '"v1"' });
    return res.end(rss([
      { t: 'Mock Engine 3.0 released with GPU particles', u: 'https://mock.example/blog/3-0?utm_source=rss', g: 'm1', d: '&lt;p&gt;New &lt;b&gt;particles&lt;/b&gt;&lt;/p&gt;' },
      { t: 'Mock Engine 2.9.1 patch notes', u: 'https://mock.example/blog/2-9-1', g: 'm2' },
    ]));
  }
  if (req.url === '/feed-500.xml') { res.writeHead(500); return res.end('boom'); }
  if (req.url === '/feed-bad.xml') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html><body>not a feed</body></html>'); }
  if (req.url?.startsWith('/v1/claude_code/routines/')) {
    let body = ''; for await (const c of req) body += c;
    fired.push({ headers: req.headers, body: JSON.parse(body) });
    if (fireMode === 'fail') { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'routine paused' } })); }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ type: 'routine_fire', claude_code_session_id: 'session_x', claude_code_session_url: 'https://claude.ai/code/session_x' }));
  }
  res.writeHead(404); res.end();
});
await new Promise((r) => mock.listen(MOCK, '127.0.0.1', r));

/* ---------- worker ---------- */
const persist = join(dir, 'state');
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'relay', '--local', '--persist-to', persist], { stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist,
  '--env-file', join(dir, '.env'), '--var', `PUBLIC_ORIGIN:${BASE}`, '--var', 'ASK_TIMEOUT_MINUTES:5', '--test-scheduled'],
  { env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = ''; wr.stdout.on('data', (d) => { log += d; }); wr.stderr.on('data', (d) => { log += d; });
const d1 = (sql) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'relay', '--local', '--persist-to', persist, '--json', '--command', sql], { env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } }).toString();
const cleanup = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* gone */ } mock.close(); rmSync(dir, { recursive: true, force: true }); };
process.on('exit', cleanup);
for (let i = 0; i < 120; i++) {
  try { if ((await fetch(`${BASE}/api/auth/me`)).ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 500));
  if (i === 119) { console.error(log); throw new Error('worker did not start'); }
}

/* ---------- helpers ---------- */
let cookie = '';
const call = async (method, path, { body, headers = {}, auth = true } = {}) => {
  const h = { ...headers };
  if (auth && cookie) h.cookie = cookie;
  if (method !== 'GET' && !('x-relay' in h) && auth) { h['x-relay'] = '1'; h.origin = BASE; }
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, headers: res.headers };
};
const ingest = (sub, token = secrets.INGEST_TOKEN) => call('POST', '/api/ingest/edition', { body: sub, auth: false, headers: token ? { authorization: `Bearer ${token}` } : {} });
const istToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const item = (o = {}) => ({
  title: 'Example Tool 2.0 adds node-based terrain erosion', canonicalUrl: 'https://tools.example/news/2-0?utm_source=x',
  categories: ['3d-art'], publishedAt: new Date(Date.now() - 3600_000).toISOString(), dateVerified: true, status: 'released',
  whatChanged: 'Version 2.0 adds erosion nodes.', whyItMatters: 'Useful for procedural terrain.', practical: ['Terrain'], tryThis: 'Erode a heightfield.',
  hardware: { summary: 'Runs on any recent GPU', estimate: true, fitsOwnerGpu: 'yes', vramGb: 4 }, pricing: 'free', runsLocally: true,
  sources: [{ url: 'https://tools.example/news/2-0', title: 'Release post', kind: 'official', reliability: 'primary' }], demos: [], significance: 70, ...o,
});
const scans = (state = 'updates') => ['3d-art', 'game-dev', 'llm'].map((c) => ({ category: c, state, note: '', failedSources: [] }));
const edition = (o = {}) => ({ editionDate: istToday, model: 'claude-sonnet-5-5', runStartedAt: new Date().toISOString(), items: [item()], rumors: [], scans: scans(), lead: ['https://tools.example/news/2-0'], ...o });

const results = [];
async function t(name, fn) {
  try { await fn(); results.push([name, 'pass']); console.log(`ok   ${name}`); }
  catch (e) { results.push([name, 'FAIL', e.message]); console.log(`FAIL ${name}\n     ${e.message}`); }
}

/* ---------- auth ---------- */
await t('unauthenticated requests are refused', async () => {
  assert.equal((await call('GET', '/api/auth/me')).json.owner, false);
  assert.equal((await call('GET', '/api/edition/latest')).status, 401);
  assert.equal((await call('GET', '/api/items')).status, 401);
});
await t('wrong passphrase is rejected; right one sets an HttpOnly SameSite=Strict cookie', async () => {
  assert.equal((await call('POST', '/api/auth/login', { body: { passphrase: 'not-the-passphrase' }, auth: false, headers: { 'x-relay': '1', origin: BASE } })).status, 401);
  const r = await call('POST', '/api/auth/login', { body: { passphrase: secrets.passphrase }, auth: false, headers: { 'x-relay': '1', origin: BASE } });
  assert.equal(r.status, 200);
  const sc = r.headers.get('set-cookie');
  assert.match(sc, /HttpOnly/i); assert.match(sc, /SameSite=Strict/i);
  cookie = sc.split(';')[0];
  assert.equal((await call('GET', '/api/auth/me')).json.owner, true);
});
await t('state-changing requests need the X-Relay header and same origin (CSRF)', async () => {
  assert.equal((await call('POST', '/api/visit', { headers: { 'x-relay': '', origin: BASE } })).status, 403);
  assert.equal((await call('POST', '/api/visit', { headers: { 'x-relay': '1', origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call('POST', '/api/visit')).status, 200);
});
await t('responses carry security headers and no-store', async () => {
  const r = await call('GET', '/api/auth/me');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

/* ---------- ingestion ---------- */
await t('ingestion requires the ingest token (not the answer token)', async () => {
  assert.equal((await ingest(edition(), null)).status, 401);
  assert.equal((await ingest(edition(), secrets.ANSWER_TOKEN)).status, 401);
});
await t('invalid submissions are rejected with 422', async () => {
  assert.equal((await ingest({ ...edition(), items: [item({ canonicalUrl: 'not a url' })] })).status, 422);
  assert.equal((await ingest({ ...edition(), items: [item({ categories: ['made-up'] })] })).status, 422);
  assert.equal((await ingest({ ...edition(), editionDate: '2020-01-01' })).status, 422);
  assert.equal((await call('POST', '/api/ingest/edition', { body: '{bad json', auth: false, headers: { authorization: `Bearer ${secrets.INGEST_TOKEN}` } })).status, 400);
});
await t('valid edition is stored with canonical URL, lead and per-volume scans', async () => {
  const r = await ingest(edition());
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.stats.inserted, 1);
  const latest = (await call('GET', '/api/edition/latest')).json;
  assert.equal(latest.edition.date, istToday);
  assert.equal(latest.leads.length, 1);
  assert.equal(latest.leads[0].canonicalUrl, 'https://tools.example/news/2-0');
  assert.equal(latest.edition.scans.length, 14);
  assert.equal(latest.edition.scans.find((s) => s.id === 'radar').state, 'not-scanned');
});
await t('re-ingesting the same edition creates no duplicates', async () => {
  const r = await ingest(edition());
  assert.equal(r.json.stats.inserted, 0);
  const items = (await call('GET', '/api/items?limit=100')).json.items;
  assert.equal(items.filter((i) => i.canonicalUrl === 'https://tools.example/news/2-0').length, 1);
});
await t('the same story under another URL and volume merges across volumes', async () => {
  const r = await ingest(edition({ items: [item({ title: 'Example Tool 2.0 adds node based terrain erosion', canonicalUrl: 'https://mirror.example/example-tool-2', categories: ['game-dev'], sources: [{ url: 'https://mirror.example/example-tool-2', title: 'Mirror write-up', kind: 'publication', reliability: 'established' }] })], lead: [] }));
  assert.equal(r.json.stats.merged, 1, JSON.stringify(r.json.stats));
  const items = (await call('GET', '/api/items?limit=100')).json.items.filter((i) => /Example Tool 2\.0/.test(i.title));
  assert.equal(items.length, 1);
  assert.deepEqual([...items[0].categories].sort(), ['3d-art', 'game-dev']);
  assert.equal(items[0].sources.length, 2);
});
await t('rumours are kept apart and never lead', async () => {
  await ingest(edition({ items: [], rumors: [item({ title: 'Unannounced Mock GPU said to have 48 GB', canonicalUrl: 'https://rumor.example/gpu', status: 'released' })], lead: ['https://rumor.example/gpu'] }));
  const latest = (await call('GET', '/api/edition/latest')).json;
  assert.ok(!latest.leads.some((l) => l.canonicalUrl === 'https://rumor.example/gpu'));
  const rumor = (await call('GET', '/api/items?q=Unannounced')).json.items[0];
  assert.equal(rumor.status, 'rumor');
});
await t('a fully failed run never replaces the previous edition', async () => {
  const before = (await call('GET', '/api/edition/latest')).json.edition;
  const r = await ingest(edition({ items: [], scans: (await import('../../shared/categories.ts')).CATEGORIES.map((c) => ({ category: c.id, state: 'failed', note: 'timeout', failedSources: ['x'] })), lead: [] }));
  assert.equal(r.json.status, 'failed');
  const after = (await call('GET', '/api/edition/latest')).json.edition;
  assert.equal(after.newCount, before.newCount);
  assert.deepEqual(after.leadIds, before.leadIds);
});
await t('quiet and failed volumes stay distinguishable', async () => {
  await ingest(edition({ items: [], lead: [], scans: [
    { category: 'llm', state: 'quiet', note: 'No significant updates', failedSources: [] },
    { category: 'comfyui', state: 'failed', note: 'Changelog timed out', failedSources: ['ComfyUI changelog'] },
  ] }));
  const cats = (await call('GET', '/api/categories')).json.categories;
  assert.equal(cats.find((c) => c.id === 'llm').status.state, 'quiet');
  assert.equal(cats.find((c) => c.id === 'comfyui').status.state, 'failed');
  assert.deepEqual(cats.find((c) => c.id === 'comfyui').status.failedSources, ['ComfyUI changelog']);
});
await t('research context reports missed days and known URLs for recovery and dedupe', async () => {
  const r = await call('GET', '/api/ingest/context', { auth: false, headers: { authorization: `Bearer ${secrets.INGEST_TOKEN}` } });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.missedDates));
  assert.ok(r.json.knownUrls.includes('https://tools.example/news/2-0'));
  assert.equal(r.json.categories.length, 14);
});

/* ---------- reading, search, filters, state ---------- */
await t('full-text search and filters', async () => {
  assert.equal((await call('GET', '/api/items?q=erosion')).json.items.filter((i) => i.status !== 'rumor').length, 1);
  assert.equal((await call('GET', '/api/items?q=zzzznothing')).json.items.length, 0);
  assert.equal((await call('GET', '/api/items?category=game-dev')).json.items.length, 1);
  assert.equal((await call('GET', '/api/items?free=true&local=true&fits=true')).json.items.filter((i) => i.status !== 'rumor').length, 1);
  assert.equal((await call('GET', '/api/items?oss=true')).json.items.filter((i) => /Example Tool/.test(i.title)).length, 0);
  assert.equal((await call('GET', '/api/items?q=%22unterminated')).status < 500, true);
  assert.equal((await call('GET', '/api/items?limit=9999')).status, 422);
});
await t('saved, read later and read state persist', async () => {
  const id = (await call('GET', '/api/items?q=erosion')).json.items[0].id;
  assert.equal((await call('POST', `/api/items/${id}/state`, { body: { saved: true, readLater: true, read: true } })).status, 200);
  assert.equal((await call('GET', '/api/items?saved=true')).json.items[0].id, id);
  assert.equal((await call('GET', '/api/items?later=true')).json.items[0].id, id);
  assert.equal((await call('GET', `/api/items/${id}`)).json.item.read, true);
  assert.equal((await call('POST', `/api/items/${id}/state`, { body: { saved: 'yes' } })).status, 422);
});
await t('follow and favourite preferences', async () => {
  assert.equal((await call('POST', '/api/categories/comfyui/prefs', { body: { followed: false, favorite: true } })).status, 200);
  const c = (await call('GET', '/api/categories')).json.categories.find((x) => x.id === 'comfyui');
  assert.equal(c.followed, false); assert.equal(c.favorite, true);
  assert.equal((await call('POST', '/api/categories/nope/prefs', { body: { followed: true } })).status, 404);
});
await t('watchlist validation', async () => {
  assert.deepEqual((await call('PUT', '/api/watchlist', { body: { keywords: ['Houdini', 'houdini', 'gguf'] } })).json.keywords, ['houdini', 'gguf']);
  assert.equal((await call('PUT', '/api/watchlist', { body: { keywords: ['x'.repeat(200)] } })).status, 422);
});

/* ---------- feed collector ---------- */
await t('custom sources must be https unless local test feeds are allowed', async () => {
  assert.equal((await call('POST', '/api/sources', { body: { name: 'Plain', homepage: 'https://p.example', feedUrl: 'http://p.example/feed', categories: ['radar'], kind: 'official', reliability: 'primary' } })).status, 422);
});
await t('collector checkpoints good feeds and records broken ones with backoff', async () => {
  for (const [name, path] of [['Mock OK', '/feed-ok.xml'], ['Mock 500', '/feed-500.xml'], ['Mock Bad', '/feed-bad.xml']]) {
    const r = await call('POST', '/api/sources', { body: { name, homepage: 'https://mock.example', feedUrl: `${M}${path}`, categories: ['game-dev'], kind: 'official', reliability: 'primary' } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
  }
  const c1 = await call('POST', '/api/collect?force=1');
  assert.equal(c1.status, 200, JSON.stringify(c1.json));
  const src = (await call('GET', '/api/sources')).json.sources;
  const ok = src.find((s) => s.name === 'Mock OK'), bad = src.find((s) => s.name === 'Mock 500'), html = src.find((s) => s.name === 'Mock Bad');
  assert.ok(ok.last_ok_at); assert.equal(ok.last_status, 'ok');
  assert.equal(bad.last_status, 'error'); assert.equal(bad.fail_count, 1);
  assert.equal(html.last_status, 'error');
  const feedItems = (await call('GET', '/api/items?origin=feed&limit=100')).json.items;
  assert.equal(feedItems.length, 2);
  assert.ok(feedItems.every((i) => i.status === 'unverified' && !i.summarized));
  assert.ok(feedItems.some((i) => i.canonicalUrl === 'https://mock.example/blog/3-0'));
  // Second pass: nothing new, no duplicates.
  await call('POST', '/api/collect?force=1');
  assert.equal((await call('GET', '/api/items?origin=feed&limit=100')).json.items.length, 2);
  const failed = (await call('GET', '/api/status')).json.failedSources.map((f) => f.name);
  assert.ok(failed.includes('Mock 500') && failed.includes('Mock Bad'));
});
await t('a feed entry never overwrites researched analysis', async () => {
  const ing = await ingest(edition({ items: [item({ title: 'Mock Engine 3.0 released with GPU particles', canonicalUrl: 'https://mock.example/blog/3-0', categories: ['game-dev'], whatChanged: 'Researched summary.' })], lead: [] }));
  assert.equal(ing.status, 200, JSON.stringify(ing.json));
  assert.equal(ing.json.stats.merged, 1, JSON.stringify(ing.json.stats));
  await call('POST', '/api/collect?force=1');
  const found = (await call('GET', '/api/items?q=particles')).json.items;
  assert.equal(found.length, 1, JSON.stringify(found.map((i) => [i.id, i.origin, i.whatChanged])));
  const it = found[0];
  assert.equal(it.whatChanged, 'Researched summary.');
  assert.equal(it.summarized, true);
});

/* ---------- questions: Workflow B ---------- */
let job;
await t('asking creates a job and fires the task with an opaque job id; trigger ack is not an answer', async () => {
  const r = await call('POST', '/api/ask', { body: { question: 'Will Example Tool run on my GPU?', articleId: null, category: '3d-art', threadId: 'a'.repeat(32) } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  job = r.json.job;
  assert.equal(job.status, 'researching');
  assert.equal(job.answer, null);
  assert.equal(job.sessionUrl, 'https://claude.ai/code/session_x');
  assert.equal(fired.length, 1);
  assert.equal(fired[0].headers.authorization, 'Bearer test-fire-token-not-real');
  const payload = JSON.parse(fired[0].body.text);
  assert.equal(payload.relay_job.id, job.id);
  assert.equal(payload.relay_job.callback, `${BASE}/api/ask/${job.id}/answer`);
  assert.match(payload.relay_job.nonce, /^[A-Za-z0-9_-]{32,}$/);
  assert.ok(!JSON.stringify(payload).includes(secrets.ANSWER_TOKEN), 'answer token must never be sent in the fire payload');
});
await t('duplicate questions within ten minutes reuse the job', async () => {
  const r = await call('POST', '/api/ask', { body: { question: 'Will Example Tool run on my GPU?', articleId: null, category: '3d-art', threadId: 'a'.repeat(32) } });
  assert.equal(r.json.job.id, job.id);
  assert.equal(fired.length, 1);
});
await t('concurrency is limited to two active questions', async () => {
  const second = await call('POST', '/api/ask', { body: { question: 'Second question?', threadId: 'a'.repeat(32) } });
  assert.equal(second.status, 201);
  const third = await call('POST', '/api/ask', { body: { question: 'Third question?', threadId: 'a'.repeat(32) } });
  assert.equal(third.status, 429);
});
await t('answer callback needs the answer token, the matching job and its nonce; it is single use', async () => {
  const nonce = JSON.parse(fired[0].body.text).relay_job.nonce;
  const cb = { nonce, status: 'answered', answer: 'Yes, it needs about 4 GB.', citations: [{ url: 'https://tools.example/news/2-0', title: 'Release post' }], uncertainty: 'VRAM figure is an estimate.', model: 'claude-sonnet-5-5' };
  const post = (id, body, token) => call('POST', `/api/ask/${id}/answer`, { body, auth: false, headers: token ? { authorization: `Bearer ${token}` } : {} });
  assert.equal((await post(job.id, cb, null)).status, 401);
  assert.equal((await post(job.id, cb, secrets.INGEST_TOKEN)).status, 401);
  assert.equal((await post(job.id, { ...cb, nonce: 'x'.repeat(43) }, secrets.ANSWER_TOKEN)).status, 403);
  const other = JSON.parse(fired[1].body.text).relay_job.id;
  assert.equal((await post(other, cb, secrets.ANSWER_TOKEN)).status, 403, 'nonce of one job must not answer another');
  assert.equal((await post(job.id, cb, secrets.ANSWER_TOKEN)).status, 200);
  const got = (await call('GET', `/api/ask/${job.id}`)).json.job;
  assert.equal(got.status, 'answered'); assert.equal(got.citations.length, 1); assert.equal(got.uncertainty, 'VRAM figure is an estimate.');
  assert.equal((await post(job.id, cb, secrets.ANSWER_TOKEN)).status, 409, 'replay must be refused');
});
await t('jobs past their deadline time out and refuse late answers', async () => {
  const other = JSON.parse(fired[1].body.text).relay_job;
  d1(`UPDATE jobs SET deadline_at = '2000-01-01T00:00:00.000Z' WHERE id = '${other.id}'`);
  assert.equal((await call('GET', `/api/ask/${other.id}`)).json.job.status, 'timeout');
  const late = await call('POST', `/api/ask/${other.id}/answer`, { body: { nonce: other.nonce, status: 'answered', answer: 'late', model: 'm' }, auth: false, headers: { authorization: `Bearer ${secrets.ANSWER_TOKEN}` } });
  assert.ok([409, 410].includes(late.status));
});
await t('a refused trigger is reported as failed, never as answered', async () => {
  fireMode = 'fail';
  const r = await call('POST', '/api/ask', { body: { question: 'What changed in ComfyUI?', threadId: 'b'.repeat(32) } });
  assert.equal(r.json.job.status, 'failed');
  assert.match(r.json.job.error, /HTTP 400/);
  fireMode = 'ok';
});
await t('streaming Messages API stays disabled without explicit authorisation', async () => {
  const r = await call('POST', '/api/ask/stream', { body: { question: 'hi' } });
  assert.equal(r.status, 403); assert.equal(r.json.error, 'api_disabled');
});

/* ---------- notifications ---------- */
await t('push subscriptions only accept known push services', async () => {
  const bad = await call('POST', '/api/push/subscribe', { body: { endpoint: 'https://evil.example/push', keys: { p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) } } });
  assert.equal(bad.status, 422);
  const t1 = await call('POST', '/api/push/test');
  assert.equal(t1.status, 200); assert.equal(t1.json.sent, 0);
});
await t('an edition from another model is flagged, not hidden', async () => {
  const r = await ingest(edition({ model: 'some-other-model', items: [], lead: [], scans: scans('quiet') }));
  assert.equal(r.status, 200);
  const n = (await call('GET', '/api/notifications')).json.notifications;
  assert.ok(n.some((x) => x.kind === 'system' && /some-other-model/.test(x.body)));
});
await t('the inbox records editions and answers', async () => {
  const n = (await call('GET', '/api/notifications')).json.notifications;
  assert.ok(n.some((x) => x.kind === 'edition'));
  assert.ok(n.some((x) => x.kind === 'answer'));
});
await t('status reports schedule, failures and storage', async () => {
  const s = (await call('GET', '/api/status')).json;
  assert.equal(s.ai.questions, 'routine');
  assert.equal(s.ai.apiStreaming, 'disabled');
  assert.ok(s.storage.items >= 3);
});

/* ---------- rate limiting (last: it locks this IP out of login) ---------- */
await t('login is rate limited', async () => {
  let last = 0;
  for (let i = 0; i < 6; i++) last = (await call('POST', '/api/auth/login', { body: { passphrase: 'wrong-passphrase-x' }, auth: false, headers: { 'x-relay': '1', origin: BASE } })).status;
  assert.equal(last, 429);
});

const failed = results.filter((r) => r[1] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} API tests passed`);
cleanup();
process.exit(failed.length ? 1 : 0);
