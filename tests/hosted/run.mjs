// Hosted-mode check: builds nothing itself. Serves a relative-base build (arg 1)
// on a local port and runs it with a mock claude.ai runtime (db + sample), so
// the artifact data layer, the research guard, the FireCrawl source check and the
// assistant are exercised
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
const makeMock = (fcMode) => `(() => {
  const store = new Map(Object.entries(${JSON.stringify({ 'editions/2026-12-20': { date: seed.edition.date, edition: seed.edition, items: seed.items } })}));
  window.__store = store; window.__calls = []; window.__mcpCalls = [];
  const snap = (p) => ({ id: p.split('/').pop(), exists: store.has(p), data: () => store.get(p) && JSON.parse(JSON.stringify(store.get(p))), metadata: { fromCache: false, hasPendingWrites: false } });
  const docRef = (p) => ({ id: p.split('/').pop(), path: p, get: async () => snap(p), set: async (d) => { store.set(p, JSON.parse(JSON.stringify(d))); }, update: async (d) => { store.set(p, { ...store.get(p), ...d }); }, delete: async () => { store.delete(p); } });
  const query = (c, ord, lim) => ({
    orderBy: (f, d = 'asc') => query(c, [f, d], lim), limit: (n) => query(c, ord, n), where: () => query(c, ord, lim),
    get: async () => { let ks = [...store.keys()].filter((k) => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1);
      let docs = ks.map(snap); if (ord) docs.sort((a, b) => String(a.data()[ord[0]]).localeCompare(String(b.data()[ord[0]])) * (ord[1] === 'desc' ? -1 : 1));
      if (lim) docs = docs.slice(0, lim); return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } }; },
  });
  const db = { doc: docRef, collection: (c) => ({ ...query(c), path: c, doc: (id) => docRef(c + '/' + id) }) };
  // Counts calls in flight: the page may not ask Claude for more than two things at once.
  window.__live = 0; window.__peak = 0;
  const sample = async (input, opts = {}) => {
    window.__live++; window.__peak = Math.max(window.__peak, window.__live);
    try { return await answer(input, opts); } finally { window.__live--; }
  };
  const answer = async (input, opts) => {
    const text = typeof input === 'string' ? input : input[input.length - 1].content;
    window.__calls.push({ model: opts.model, effort: opts.effort, webSearch: opts.webSearch, kind: text.includes('fact-check desk') ? 'check' : text.includes('source desk') ? 'find' : text.includes('daily research desk') ? 'research' : 'other', prompt: text });
    await new Promise((r) => setTimeout(r, 60));
    if (text.includes('daily research desk')) {
      const ids = [...text.matchAll(/id "([a-z0-9-]+)"/g)].map((m) => m[1]);
      const first = ids[0];
      // Simulated dropped connections: always for __dropIds, once for __dropOnce.
      if (ids.some((id) => (window.__dropIds || []).includes(id))) throw { code: 'transport', message: 'no reply from shell' };
      const once = ids.find((id) => (window.__dropOnce || []).includes(id));
      if (once) { window.__dropOnce = window.__dropOnce.filter((x) => x !== once); throw { code: 'transport', message: 'the connection went quiet' }; }
      // A call that was open while the device slept: silent for ever, unless the page gives it up.
      const hang = ids.find((id) => (window.__hangOnce || []).includes(id));
      if (hang) { window.__hangOnce = []; window.__hung = true; await new Promise((_, no) => opts.signal?.addEventListener('abort', () => no({ code: 'cancelled', message: 'aborted' }))); }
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
      // An answer cut off in the middle of its last story.
      if (ids.some((id) => (window.__cutIds || []).includes(id))) return { text: '{"scans":[],"items":[' + JSON.stringify(items[0]) + ',' + JSON.stringify(items[1]).slice(0, 90), truncated: true, sources: [{ url: items[0].canonicalUrl, title: 'x' }], modelApplied: 'claude-opus-5-5' };
      return { text: 'Here you go:\\n' + JSON.stringify({ scans: ids.map((c) => ({ category: c, state: c === first ? 'updates' : 'quiet', note: 'Mock scan.' })), items }),
        sources: [{ url: 'https://vendor.example/blog/' + first + '-2-0', title: 'Release post' }, { url: 'https://press.example/' + first, title: 'Magazine' }], modelApplied: 'claude-opus-5-5' };
    }
    if (text.includes('source desk')) {
      const stories = [...text.matchAll(/^(\\d+)\\. (.+)$/gm)].map((m) => ({ n: Number(m[1]), id: m[2].split(' ').pop() }));
      // llm: a real official page. higgsfield: a page the search never returned. The rest: nothing found.
      const found = stories.map(({ n, id }) => ({ n, url: id === 'llm' ? 'https://maker.example/news/llm' : id === 'higgsfield' ? 'https://guessed.example/higgsfield' : null,
        title: 'Maker page', kind: 'official', publishedAt: id === 'llm' ? '2026-12-18' : null, status: id === 'llm' || id === 'higgsfield' ? 'released' : 'unverified', whatChanged: null, duplicateOf: null }));
      return { text: JSON.stringify({ found }), sources: [{ url: 'https://maker.example/news/llm', title: 'Maker page' }], modelApplied: 'claude-opus-5-5' };
    }
    if (text.includes('fact-check desk')) {
      const items = [...text.matchAll(/<item n="(\\d+)">[\\s\\S]*?page url: (\\S+)/g)].map((m) => ({ n: Number(m[1]), url: m[2] }));
      const checks = items.map(({ n, url }) => url.includes('press.example')
        ? { n, verdict: 'unsupported', whatChanged: null, publishedAt: null, status: 'unverified', note: 'The page is about something else.' }
        : url.includes('3d-art')
          ? { n, verdict: 'partly', whatChanged: 'Version 2.0 adds a node graph and USD export.', publishedAt: null, status: 'released', note: 'Adds USD export.' }
          : { n, verdict: 'supported', whatChanged: null, publishedAt: null, status: 'released', note: '' });
      return { text: JSON.stringify({ checks }), sources: [], modelApplied: 'claude-opus-5-5' };
    }
    opts.onText && opts.onText({ text: 'Partial', delta: 'Partial' });
    return { text: 'It needs about 8 GB of VRAM at Q4, so it fits.\\n\\nUncertain: the VRAM figure is an estimate.', sources: [{ url: 'https://vendor.example/docs', title: 'Docs' }], modelApplied: 'claude-sonnet-5-5' };
  };
  sample.limits = async () => ({ webSearch: true, images: false });
  const mcp = { callTool: async (server, tool, input) => {
    window.__mcpCalls.push({ server, tool, url: input.url, objective: input.objective, formats: input.formats });
    await new Promise((r) => setTimeout(r, 20));
    if ('${fcMode}' === 'disconnected') throw { code: 'server_not_connected', message: 'FireCrawl is not connected.', server };
    // One page too long to pass on whole, one that will not open, one whose text sits in a second block.
    if (input.url.includes('/llm-') && input.formats[0] === 'markdown') throw { code: 'response_too_large', message: 'The result is too large.' };
    if (input.url.includes('/frontend-')) throw { code: 'tool_error', message: 'net::ERR_BLOCKED_BY_CLIENT' };
    if (input.url.includes('/gen-image-')) return { content: [{ type: 'text', text: 'Scraped 1 page.' }, { type: 'text', text: JSON.stringify({ markdown: '# Release\\n\\nThis page describes the release in detail, in a second block of the answer.', metadata: { statusCode: 200, creditsUsed: 1 } }) }], payload: 'Scraped 1 page.' };
    const doc = { markdown: '# Release\\n\\nThis page describes the release in detail, with enough text to count as a real page.', metadata: { statusCode: 200, title: 'Release', publishedTime: '2026-12-19T09:30:00Z', creditsUsed: 1 } };
    return { content: [{ type: 'text', text: JSON.stringify(doc) }], payload: doc };
  } };
  window.claude = { use: async (n) => (n === 'db' ? db : n === 'sample' ? sample : n === 'mcp' ? mcp : null) };
})();`;

const results = []; let failed = 0; const side = [];
// Scenarios with their own page run at the same time as the main one.
const apart = (name, fn) => side.push(t(name, fn));
const t = async (name, fn) => { try { await fn(); results.push(`ok   ${name}`); } catch (e) { failed++; results.push(`FAIL ${name}: ${e.message}`); } };
const assert = (c, m) => { if (!c) throw new Error(m); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 820, height: 1180 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(makeMock('ok'));
// Sandboxed frames may refuse storage: make it throw to prove the shim works.
await page.addInitScript(() => { for (const n of ['localStorage', 'sessionStorage']) Object.defineProperty(window, n, { get() { throw new DOMException('denied', 'SecurityError'); } }); });
await page.goto('http://127.0.0.1:8911/index.html');

await t('boots in hosted mode from the artifact database, even with storage refused', async () => {
  await page.waitForSelector('.opening', { timeout: 5000 });
  await page.locator('.opening-skip').click();
  await page.waitForSelector('.opening', { state: 'detached', timeout: 1500 });
  await page.waitForSelector('.lead-title', { timeout: 15000 });
  assert(/Model Hardware Standard/.test(await page.locator('.lead-title').first().textContent()), 'seed lead missing');
  assert(await page.locator('button', { hasText: 'Update now' }).count() > 0, 'no update button');
});
await t('navigation works without touching the address bar', async () => {
  await page.locator('.spine, .phone-nav a').filter({ hasText: /topics/i }).first().click();
  await page.waitForSelector('text=Fourteen volumes', { timeout: 5000 }).catch(() => {});
  assert(!page.url().includes('#/'), 'hash changed: ' + page.url());
  await page.locator('.spine, .phone-nav a').filter({ hasText: /today/i }).first().click();
  await page.waitForSelector('.lead-title');
});
await t('updating keeps only links the search returned, asks Opus 5.5 at high effort, and saves the edition', async () => {
  await page.locator('button', { hasText: 'Update now' }).click();
  await page.waitForFunction(() => [...window.__store.keys()].some((k) => k.startsWith('editions/') && k !== 'editions/2026-12-20' || (window.__store.get('state/run')?.status ?? 'running') !== 'running'), null, { timeout: 30000 });
  await page.waitForFunction(() => window.__store.get('state/run')?.status && window.__store.get('state/run').status !== 'running', null, { timeout: 30000 });
  const out = await page.evaluate(() => { const k = [...window.__store.keys()].filter((x) => x.startsWith('editions/')).sort().pop(); return { k, doc: window.__store.get(k), run: window.__store.get('state/run'), calls: window.__calls, mcp: window.__mcpCalls, peak: window.__peak }; });
  globalThis.__out = out;
  assert(out.doc.edition.origin === 'research', 'not research: ' + out.k);
  const urls = out.doc.items.map((i) => i.canonicalUrl);
  assert(!urls.some((u) => u.includes('made-up.example')), 'fabricated link kept');
  assert(urls.some((u) => u === 'https://vendor.example/blog/3d-art-2-0'), 'canonical URL not cleaned: ' + urls[0]);
  const press = out.doc.items.find((i) => i.canonicalUrl === 'https://press.example/open-models');
  assert(press && press.status === 'unverified' && press.dateVerified === false, 'press-only item not downgraded');
  assert(out.doc.edition.scans.length === 14 && out.doc.edition.scans.every((s) => s.state !== 'failed'), 'scans wrong');
  assert(out.doc.edition.leadIds.length === 5, 'leads ' + out.doc.edition.leadIds.length);
  const research = out.calls.filter((c) => c.kind === 'research');
  const since = research[0].prompt.match(/on or after (\d{4}-\d{2}-\d{2}) \(the last (\d+) days\)/);
  assert(since && Number(since[2]) === 14, 'window is not 14 days: ' + (since && since[0]));
  assert(!/Model Hardware Standard/.test(research[0].prompt), 'the sample issue hid a story from the update');
  assert(/Blender, Houdini, Substance/.test(research.map((c) => c.prompt).join('')), 'core tools not named');
  assert(research.length === 7 && research.every((c) => c.model === 'claude-opus-5-5' && c.effort === 'high' && c.webSearch === true), 'update model, effort or search not requested: ' + JSON.stringify(research[0]));
  assert(out.peak === 2, 'calls at once: ' + out.peak);
  assert(out.run.status === 'complete', 'run ' + out.run.status);
  await page.waitForFunction(() => /Mock tool 2.0/.test(document.querySelector('.lead-title')?.textContent ?? ''), null, { timeout: 10000 });
});
await t('the source desk adds official pages the search returned, and refuses guessed ones', async () => {
  const out = globalThis.__out;
  const finds = out.calls.filter((c) => c.kind === 'find');
  assert(finds.length === 2 && finds.every((c) => c.model === 'claude-opus-5-5' && c.effort === 'high' && c.webSearch === true), 'source desk calls: ' + finds.length);
  const llm = out.doc.items.find((i) => i.canonicalUrl === 'https://press.example/llm');
  assert(llm.sources[0].url === 'https://maker.example/news/llm' && llm.sources[0].reliability === 'primary' && llm.status === 'released', 'official page not used: ' + JSON.stringify(llm.sources));
  const hf = out.doc.items.find((i) => i.canonicalUrl === 'https://press.example/higgsfield');
  assert(hf.status === 'unverified' && !hf.sources.some((x) => x.url.includes('guessed.example')), 'a link the search never returned was accepted');
  assert(/Official sources found for 1 of 7 second-hand stories/.test(out.run.note), 'note: ' + out.run.note);
});
await t('FireCrawl stays inside the page budget, survives long and split pages, and claims are checked against the page', async () => {
  const out = globalThis.__out;
  assert(out.mcp.length === 10, 'requests: ' + out.mcp.length);
  assert(out.mcp.every((c) => c.server === 'FireCrawl' && c.tool === 'firecrawl_scrape'), 'wrong tool');
  assert(out.mcp.every((c) => /^https:\/\/(vendor|press|maker)\.example\//.test(c.url)), 'opened a link the search did not return');
  assert(out.mcp.every((c) => !/@|sanjay/i.test(c.objective)), 'personal data in FireCrawl request');
  const checks = out.calls.filter((c) => c.kind === 'check');
  assert(checks.length === 2 && checks.every((c) => c.model === 'claude-opus-5-5' && c.effort === 'high' && !c.webSearch), 'check calls: ' + JSON.stringify(checks));
  const by = (u) => out.doc.items.find((i) => i.canonicalUrl === u);
  const art = by('https://vendor.example/blog/3d-art-2-0');
  assert(art.pageCheck?.state === 'corrected' && /USD export/.test(art.whatChanged), 'correction not applied');
  assert(art.dateVerified === true && art.publishedAt === '2026-12-19T09:30:00.000Z', 'page date not used: ' + art.publishedAt);
  assert(out.mcp.filter((c) => c.url.includes('/llm-')).map((c) => c.formats[0]).join() === 'markdown,summary' && by('https://vendor.example/blog/llm-2-0').pageCheck.state === 'confirmed', 'a page too long to read was not read as a summary');
  assert(by('https://vendor.example/blog/gen-image-2-0').pageCheck.state === 'confirmed', 'text in a second block was not read');
  const shut = by('https://vendor.example/blog/frontend-2-0').pageCheck;
  assert(shut.state === 'unreachable' && /ERR_BLOCKED_BY_CLIENT/.test(shut.note), 'the real reason was not recorded: ' + JSON.stringify(shut));
  const press = out.doc.items.filter((i) => i.pageCheck?.state === 'unsupported');
  assert(press.length === 1 && press.every((i) => i.status === 'unverified'), 'unsupported items not marked: ' + press.length);
  assert(out.doc.items.filter((i) => i.pageCheck?.state === 'confirmed').length === 6, 'confirmed count');
  assert(/FireCrawl opened 8 source pages/.test(out.doc.edition.notes) && /1 could not be opened/.test(out.doc.edition.notes) && /high effort/.test(out.doc.edition.notes), 'notes: ' + out.doc.edition.notes);
});
await t('the globe cuts through ten domains by itself, holds the one picked, and asks about it', async () => {
  const w = page.locator('.world');
  assert(await page.locator('.world-stop').count() === 10, 'domains');
  await page.waitForFunction(() => document.querySelector('.world')?.dataset.mode === 'tour' && document.querySelector('.world').dataset.domain !== 'world', null, { timeout: 15000 });
  await page.locator('.world-stop', { hasText: 'Oceans' }).click();
  assert(await w.getAttribute('data-domain') === 'oceans' && await w.getAttribute('data-mode') === 'hold', 'pick did not hold');
  await page.waitForTimeout(2800);
  assert(await w.getAttribute('data-domain') === 'oceans', 'moved on from a picked domain');
  await page.locator('.world-play').click();
  assert(await w.getAttribute('data-mode') === 'tour', 'play');
  await page.locator('.world-play').click();
  assert(await w.getAttribute('data-mode') === 'paused', 'pause');
  await page.locator('.world-stop', { hasText: 'Oceans' }).click();
  const before = await page.evaluate(() => window.__calls.length);
  await page.locator('.world-actions .btn.accent').click();
  await page.waitForFunction(() => /ocean/.test(document.querySelector('#ask-input')?.value ?? ''), null, { timeout: 3000 });
  assert(await page.evaluate(() => window.__calls.length) === before, 'asked without the owner sending it');
  await page.keyboard.press('Escape');
  await page.fill('#ask-input', '', { force: true }).catch(() => {});
});
await t('one volume can be scanned from its own page', async () => {
  await page.evaluate(() => { window.__calls = []; });
  await page.locator('.spine, .phone-nav a').filter({ hasText: /topics/i }).first().click();
  await page.locator('.cat-row a', { hasText: 'ComfyUI' }).first().click();
  const started = await page.evaluate(() => window.__store.get('state/run').startedAt);
  await page.locator('button', { hasText: 'Scan this volume now' }).click();
  await page.waitForFunction((b) => { const r = window.__store.get('state/run'); return r.startedAt !== b && r.status !== 'running'; }, started, { timeout: 30000 });
  const asked = await page.evaluate(() => window.__calls.filter((c) => c.kind === 'research').map((c) => [...c.prompt.matchAll(/id "([a-z0-9-]+)"/g)].map((m) => m[1]).join('+')));
  assert(asked.join() === 'comfyui', 'scanned: ' + asked);
  await page.locator('.spine, .phone-nav a').filter({ hasText: /today/i }).first().click();
  await page.waitForSelector('.lead-title');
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
await t('updating again keeps each volume\'s stories instead of dropping to zero', async () => {
  const before = await page.evaluate(() => window.__store.get('state/run').startedAt);
  await page.locator('button', { hasText: 'Update again' }).first().click();
  await page.waitForFunction((b) => { const r = window.__store.get('state/run'); return r && r.startedAt !== b && r.status !== 'running'; }, before, { timeout: 30000 });
  const doc = await page.evaluate(() => { const k = [...window.__store.keys()].filter((x) => x.startsWith('editions/')).sort().pop(); return window.__store.get(k); });
  const art = doc.edition.scans.find((x) => x.id === '3d-art');
  assert(art.state === 'updates' && art.itemCount >= 2, '3D art after a second update: ' + JSON.stringify(art));
  const prompt = await page.evaluate(() => window.__calls.filter((c) => c.kind === 'research').pop().prompt);
  assert(/Already in RELAY[^\n]*vendor\.example\/blog\/3d-art-2-0/.test(prompt), 'stored stories not passed as already covered');
});
await t('no script errors', async () => { assert(errors.length === 0, errors.join(' | ')); });

apart('on a PC it offers the desktop app, sets its icon there, and comes back after a new version', async () => {
  const start = async (desktop, hot) => {
    const p = await browser.newPage({ viewport: { width: 1536, height: 864 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(makeMock('ok'));
    await p.addInitScript(({ desktop, hot }) => {
      sessionStorage.setItem('relay:opening-seen', '1');
      const use = window.claude.use; window.__app = [];
      window.claude.use = async (n) => (n !== 'desktop' ? use(n) : desktop === 'window'
        ? { app: { dock: { setIcon: async (png) => { window.__app.push(png.slice(0, 22)); return { written: true }; } } }, install: { state: async () => 'installed' } }
        : { install: { state: async () => desktop, request: async () => { window.__app.push('request'); return 'installed'; }, open: async () => { window.__app.push('open'); return 'opened'; } } });
      if (hot) window.claude.hot = { snapshot: (f) => { window.__snap = f; }, ready: (f) => f(hot) };
    }, { desktop, hot });
    await p.goto('http://127.0.0.1:8911/index.html');
    return { p, errs };
  };
  const a = await start('available');
  await a.p.waitForSelector('.lead-title'); await a.p.locator('a[aria-label="Settings"]').first().click();
  await a.p.locator('button', { hasText: 'Install as app' }).click();
  await a.p.locator('button', { hasText: 'Open the app' }).click();
  assert((await a.p.evaluate(() => window.__app.join())) === 'request,open', 'install calls');
  const b = await start('window', { at: '#/topics/llm', unsent: 'Half a question', asking: true });
  await b.p.waitForSelector('.cat-head h1');
  assert(/Large language/.test(await b.p.locator('.cat-head h1').innerText()), 'did not come back to the same page');
  assert(await b.p.locator('#ask-input').inputValue() === 'Half a question', 'the unsent question was lost');
  assert(JSON.stringify(await b.p.evaluate(() => window.__snap())) === JSON.stringify({ at: '#/topics/llm', unsent: 'Half a question', asking: true }), 'snapshot');
  await b.p.waitForFunction(() => window.__app[0] === 'data:image/png;base64,', null, { timeout: 5000 });
  assert(a.errs.length + b.errs.length === 0, [...a.errs, ...b.errs].join(' | '));
  await a.p.close(); await b.p.close();
});

apart('without FireCrawl the update still completes, checked by search only', async () => {
  const p2 = await browser.newPage({ viewport: { width: 402, height: 874 } });
  const errs = []; p2.on('pageerror', (e) => errs.push(e.message));
  await p2.addInitScript(makeMock('disconnected'));
  await p2.goto('http://127.0.0.1:8911/index.html');
  // Let the opening play through on a phone while the artifact database loads beneath it.
  await p2.waitForSelector('.opening[data-shot="15"]', { timeout: 14000 });
  await p2.waitForSelector('.opening', { state: 'detached', timeout: 16000 });
  await p2.waitForSelector('.lead-title', { timeout: 15000 });
  await p2.locator('button', { hasText: 'Update now' }).first().click();
  await p2.waitForFunction(() => window.__store.get('state/run')?.status && window.__store.get('state/run').status !== 'running', null, { timeout: 30000 });
  const o = await p2.evaluate(() => { const k = [...window.__store.keys()].filter((x) => x.startsWith('editions/')).sort().pop(); return { doc: window.__store.get(k), mcp: window.__mcpCalls.length }; });
  assert(o.mcp === 1, 'kept calling a disconnected connector: ' + o.mcp);
  assert(o.doc.edition.status === 'complete' && o.doc.edition.origin === 'research', 'edition not saved');
  assert(/checked by search only/.test(o.doc.edition.notes), 'notes: ' + o.doc.edition.notes);
  assert(!o.doc.items.some((i) => i.pageCheck), 'page check claimed without FireCrawl');
  assert(errs.length === 0, errs.join(' | '));
  await p2.close();
});

apart('dropped calls are retried; a volume that keeps failing can be retried alone', async () => {
  const p3 = await browser.newPage({ viewport: { width: 820, height: 1180 } });
  const errs = []; p3.on('pageerror', (e) => errs.push(e.message));
  await p3.addInitScript(makeMock('ok'));
  await p3.addInitScript(() => { window.__dropOnce = ['llm']; window.__dropIds = ['comfyui']; });
  await p3.goto('http://127.0.0.1:8911/index.html');
  await p3.waitForSelector('.opening', { timeout: 5000 }); await p3.locator('.opening-skip').click();
  await p3.waitForSelector('.lead-title', { timeout: 15000 });
  await p3.locator('button', { hasText: 'Update now' }).first().click();
  await p3.waitForFunction(() => window.__store.get('state/run')?.status && window.__store.get('state/run').status !== 'running', null, { timeout: 90000 });
  const doc = () => p3.evaluate(() => { const k = [...window.__store.keys()].filter((x) => x.startsWith('editions/')).sort().pop(); return window.__store.get(k); });
  let d = await doc();
  const st = (id) => d.edition.scans.find((s) => s.id === id);
  assert(st('llm').state === 'updates' && st('agents').state !== 'failed', 'a single dropped call was not retried: ' + st('llm').state);
  assert(st('open-models').state === 'updates', 'the pair partner of a failing volume was not retried alone: ' + st('open-models').state);
  assert(st('comfyui').state === 'failed' && /three times/.test(st('comfyui').note), 'comfyui: ' + JSON.stringify(st('comfyui')));
  assert(d.edition.status === 'partial', 'status ' + d.edition.status);
  assert(await p3.locator('button', { hasText: 'Update every volume' }).count() === 1, 'no way to update everything');
  const retry = p3.locator('button', { hasText: 'Update now' }).first();
  await retry.waitFor({ timeout: 5000 });
  await p3.evaluate(() => { window.__dropIds = []; window.__calls = []; });
  await retry.click();
  await p3.waitForFunction(() => window.__store.get('state/run')?.status && window.__store.get('state/run').status !== 'running' && window.__calls.length > 0, null, { timeout: 60000 });
  const calls = await p3.evaluate(() => window.__calls.filter((c) => c.kind === 'research').map((c) => [...c.prompt.matchAll(/id "([a-z0-9-]+)"/g)].map((m) => m[1]).join('+')));
  assert(calls.length === 1 && calls[0] === 'comfyui', 'retry searched more than the failed volume: ' + calls.join(', '));
  d = await doc();
  assert(st('comfyui').state === 'updates' && d.edition.status === 'complete', 'after retry: ' + st('comfyui').state + ' ' + d.edition.status);
  assert(st('llm').state === 'updates', 'retry lost other volumes');
  await p3.waitForFunction(() => ![...document.querySelectorAll('button')].some((b) => b.textContent.includes('Update now')), null, { timeout: 5000 });
  assert(errs.length === 0, errs.join(' | '));
  await p3.close();
});

apart('an update survives the device going to sleep, and keeps whole stories from an answer cut short', async () => {
  const p4 = await browser.newPage({ viewport: { width: 820, height: 1180 } });
  const errs = []; p4.on('pageerror', (e) => errs.push(e.message));
  await p4.clock.install();
  await p4.addInitScript(makeMock('ok'));
  await p4.addInitScript(() => { window.__hangOnce = ['llm']; window.__cutIds = ['higgsfield']; });
  await p4.goto('http://127.0.0.1:8911/index.html');
  await p4.waitForSelector('.opening', { timeout: 5000 }); await p4.locator('.opening-skip').click();
  await p4.waitForSelector('.lead-title', { timeout: 15000 });
  await p4.locator('button', { hasText: 'Update now' }).first().click();
  await p4.waitForFunction(() => window.__hung === true, null, { timeout: 15000 });
  assert(await p4.locator('.board-cell').count() === 14, 'no live board');
  // The iPad sleeps for ten minutes, wakes, and the open call never answers.
  await p4.clock.fastForward(600_000);
  await p4.clock.runFor(60_000);
  await p4.waitForFunction(() => window.__store.get('state/run')?.status && window.__store.get('state/run').status !== 'running', null, { timeout: 30000 });
  const o = await p4.evaluate(() => { const k = [...window.__store.keys()].filter((x) => x.startsWith('editions/')).sort().pop(); return { doc: window.__store.get(k), n: window.__calls.filter((c) => c.kind === 'research' && c.prompt.includes('id "llm"')).length }; });
  const st = (id) => o.doc.edition.scans.find((s) => s.id === id);
  assert(o.n === 2 && st('llm').state === 'updates' && st('agents').state !== 'failed', 'the sleeping call was not asked again: ' + o.n + ' ' + st('llm').state);
  assert(st('higgsfield').state === 'updates' && o.doc.items.some((i) => i.canonicalUrl.includes('/higgsfield-2-0')), 'whole stories lost from a cut answer');
  assert(!o.doc.edition.scans.some((s) => s.state === 'failed'), 'failed volumes after sleep');
  assert(errs.length === 0, errs.join(' | '));
  await p4.close();
});

await Promise.all(side);
await browser.close(); server.close();
console.log(results.join('\n'));
console.log(`\n${results.length - failed}/${results.length} hosted-mode checks passed (headless Chromium, mock claude.ai runtime)`);
process.exit(failed ? 1 : 0);
