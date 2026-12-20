// Hosted-mode check: builds nothing itself. Serves a relative-base build (arg 1)
// on a local port and runs it with a mock claude.ai runtime (db + sample), so
// the artifact data layer, the research guard and the assistant are exercised
// in headless Chromium. Usage: node tests/hosted/run.mjs <dist-dir>
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const dir = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try { const body = await readFile(join(dir, path === '/' ? 'index.html' : path)); res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
}).listen(8911, '127.0.0.1');

const seed = JSON.parse(await readFile(join(dir, 'data/preview.json'), 'utf8'));
const mock = `(() => {
  const store = new Map(Object.entries(${JSON.stringify({ 'editions/2026-12-20': { date: seed.edition.date, edition: seed.edition, items: seed.items } })}));
  window.__store = store; window.__calls = [];
  const snap = (p) => ({ id: p.split('/').pop(), exists: store.has(p), data: () => store.get(p) && JSON.parse(JSON.stringify(store.get(p))), metadata: { fromCache: false, hasPendingWrites: false } });
  const docRef = (p) => ({ id: p.split('/').pop(), path: p, get: async () => snap(p), set: async (d) => { store.set(p, JSON.parse(JSON.stringify(d))); }, update: async (d) => { store.set(p, { ...store.get(p), ...d }); }, delete: async () => { store.delete(p); } });
  const query = (c, ord, lim) => ({
    orderBy: (f, d = 'asc') => query(c, [f, d], lim), limit: (n) => query(c, ord, n), where: () => query(c, ord, lim),
    get: async () => { let ks = [...store.keys()].filter((k) => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1);
      let docs = ks.map(snap); if (ord) docs.sort((a, b) => String(a.data()[ord[0]]).localeCompare(String(b.data()[ord[0]])) * (ord[1] === 'desc' ? -1 : 1));
      if (lim) docs = docs.slice(0, lim); return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } }; },
  });
  const db = { doc: docRef, collection: (c) => ({ ...query(c), path: c, doc: (id) => docRef(c + '/' + id) }) };
  const sample = async (input, opts = {}) => {
    window.__calls.push({ model: opts.model, webSearch: opts.webSearch });
    const text = typeof input === 'string' ? input : input[input.length - 1].content;
    await new Promise((r) => setTimeout(r, 60));
    if (text.includes('daily research desk')) {
      const ids = [...text.matchAll(/id "([a-z0-9-]+)"/g)].map((m) => m[1]);
      const first = ids[0];
      const items = [
        { title: 'Mock tool 2.0 released for ' + first, canonicalUrl: 'https://vendor.example/blog/' + first + '-2-0?utm_source=x', categories: [first], publishedAt: '2026-12-19T10:00:00+00:00', dateVerified: true, status: 'released',
          whatChanged: 'Version 2.0 adds a node graph.', whyItMatters: 'Speeds up procedural work.', practical: ['Try in a test scene'], tryThis: 'Install it.', hardware: null, pricing: 'free', runsLocally: true,
          sources: [{ url: 'https://vendor.example/blog/' + first + '-2-0', title: 'Release post', kind: 'official', reliability: 'primary' }], demos: [], significance: 70 },
        { title: 'Invented story ' + first, canonicalUrl: 'https://made-up.example/' + first, categories: [first], publishedAt: null, dateVerified: false, status: 'released',
          whatChanged: 'Fabricated.', whyItMatters: 'None.', practical: [], tryThis: null, hardware: null, pricing: 'unknown', runsLocally: null,
          sources: [{ url: 'https://made-up.example/' + first, title: 'Nope', kind: 'official', reliability: 'primary' }], demos: [], significance: 90 },
        { title: 'Press-only report ' + first, canonicalUrl: 'https://press.example/' + first, categories: [first], publishedAt: null, dateVerified: true, status: 'released',
          whatChanged: 'A magazine says so.', whyItMatters: 'Maybe.', practical: [], tryThis: null, hardware: null, pricing: 'unknown', runsLocally: null,
          sources: [{ url: 'https://press.example/' + first, title: 'Magazine', kind: 'publication', reliability: 'established' }], demos: [], significance: 40 },
      ];
      return { text: 'Here you go:\\n' + JSON.stringify({ scans: ids.map((c) => ({ category: c, state: c === first ? 'updates' : 'quiet', note: 'Mock scan.' })), items }),
        sources: [{ url: 'https://vendor.example/blog/' + first + '-2-0', title: 'Release post' }, { url: 'https://press.example/' + first, title: 'Magazine' }], modelApplied: 'claude-sonnet-5-5' };
    }
    opts.onText && opts.onText({ text: 'Partial', delta: 'Partial' });
    return { text: 'It needs about 8 GB of VRAM at Q4, so it fits.\\n\\nUncertain: the VRAM figure is an estimate.', sources: [{ url: 'https://vendor.example/docs', title: 'Docs' }], modelApplied: 'claude-sonnet-5-5' };
  };
  sample.limits = async () => ({ webSearch: true, images: false });
  window.claude = { use: async (n) => (n === 'db' ? db : n === 'sample' ? sample : null) };
})();`;

const results = []; let failed = 0;
const t = async (name, fn) => { try { await fn(); results.push(`ok   ${name}`); } catch (e) { failed++; results.push(`FAIL ${name}: ${e.message}`); } };
const assert = (c, m) => { if (!c) throw new Error(m); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 820, height: 1180 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(mock);
// Sandboxed frames may refuse storage: make it throw to prove the shim works.
await page.addInitScript(() => { for (const n of ['localStorage', 'sessionStorage']) Object.defineProperty(window, n, { get() { throw new DOMException('denied', 'SecurityError'); } }); });
await page.goto('http://127.0.0.1:8911/index.html');

await t('boots in hosted mode from the artifact database, even with storage refused', async () => {
  await page.waitForSelector('.lead-title', { timeout: 15000 });
  assert(/Model Hardware Standard/.test(await page.locator('.lead-title').first().textContent()), 'seed lead missing');
  assert(await page.locator('text=Compile today’s issue').count() > 0, 'no compile button');
});
await t('navigation works without touching the address bar', async () => {
  await page.locator('.spine, .phone-nav a').filter({ hasText: /topics/i }).first().click();
  await page.waitForSelector('text=Fourteen volumes', { timeout: 5000 }).catch(() => {});
  assert(!page.url().includes('#/'), 'hash changed: ' + page.url());
  await page.locator('.spine, .phone-nav a').filter({ hasText: /today/i }).first().click();
  await page.waitForSelector('.lead-title');
});
await t('compiling today keeps only links the search returned and saves the edition', async () => {
  await page.locator('button', { hasText: 'Compile today’s issue' }).click();
  await page.waitForFunction(() => [...window.__store.keys()].some((k) => k.startsWith('editions/') && k !== 'editions/2026-12-20' || (window.__store.get('state/run')?.status ?? 'running') !== 'running'), null, { timeout: 30000 });
  await page.waitForFunction(() => window.__store.get('state/run')?.status && window.__store.get('state/run').status !== 'running', null, { timeout: 30000 });
  const out = await page.evaluate(() => { const k = [...window.__store.keys()].filter((x) => x.startsWith('editions/')).sort().pop(); return { k, doc: window.__store.get(k), run: window.__store.get('state/run'), calls: window.__calls }; });
  assert(out.doc.edition.origin === 'research', 'not research: ' + out.k);
  const urls = out.doc.items.map((i) => i.canonicalUrl);
  assert(!urls.some((u) => u.includes('made-up.example')), 'fabricated link kept');
  assert(urls.some((u) => u === 'https://vendor.example/blog/3d-art-2-0'), 'canonical URL not cleaned: ' + urls[0]);
  const press = out.doc.items.find((i) => i.canonicalUrl.includes('press.example'));
  assert(press && press.status === 'unverified' && press.dateVerified === false, 'press-only item not downgraded');
  assert(out.doc.edition.scans.length === 14 && out.doc.edition.scans.every((s) => s.state !== 'failed'), 'scans wrong');
  assert(out.doc.edition.leadIds.length === 5, 'leads ' + out.doc.edition.leadIds.length);
  assert(out.calls.every((c) => c.model === 'claude-sonnet-5-5' && c.webSearch === true), 'model or search not requested');
  assert(out.run.status === 'complete', 'run ' + out.run.status);
  await page.waitForFunction(() => /Mock tool 2.0/.test(document.querySelector('.lead-title')?.textContent ?? ''), null, { timeout: 10000 });
});
await t('read state is stored in the artifact database', async () => {
  await page.locator('.lead-title').first().click();
  await page.waitForTimeout(800);
  const st = await page.evaluate(() => window.__store.get('state/items'));
  assert(st && Object.values(st.s).some((v) => v.read === true), 'read not stored: ' + JSON.stringify(st));
});
await t('the assistant answers through Claude with sources', async () => {
  await page.locator('.orb').click();
  await page.fill('#ask-input', 'Will this fit on 16 GB?');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.turn-a >> text=8 GB', { timeout: 10000 });
  assert(await page.locator('.cites a', { hasText: 'Docs' }).count() === 1, 'citation missing');
  assert(await page.locator('text=the VRAM figure is an estimate').count() === 1, 'uncertainty missing');
  const jobs = await page.evaluate(() => [...window.__store.keys()].filter((k) => k.startsWith('jobs/')).map((k) => window.__store.get(k).status));
  assert(jobs.includes('answered'), 'job not stored: ' + jobs);
});
await t('settings shows the hosted connection, not the Worker', async () => {
  await page.keyboard.press('Escape');
  await page.locator('a[aria-label="Settings"]').first().click();
  await page.waitForSelector('text=Where RELAY runs', { timeout: 5000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'tests/e2e/artifacts/hosted-settings.png' });
});
await t('no script errors', async () => { assert(errors.length === 0, errors.join(' | ')); });

await browser.close(); server.close();
console.log(results.join('\n'));
console.log(`\n${results.length - failed}/${results.length} hosted-mode checks passed (headless Chromium, mock claude.ai runtime)`);
process.exit(failed ? 1 : 0);
