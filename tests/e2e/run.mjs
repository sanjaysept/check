// RELAY end-to-end checks in headless Chromium against a running Worker with the seed edition.
//   npm run dev:worker & node scripts/seed.mjs; node tests/e2e/run.mjs [--base http://127.0.0.1:8787] [--part 1/3]
// --part runs every third check, so three processes can share the suite.
// Headless Chromium only: this is not Safari or a physical iPad.
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const args = process.argv.slice(2);
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'http://127.0.0.1:8787';
const out = 'tests/e2e/artifacts';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const STATE = `${out}/.session.json`;
async function session() {
  let ctx = existsSync(STATE) ? await browser.newContext({ storageState: STATE }) : await browser.newContext();
  if (!(await (await ctx.request.get(`${base}/api/auth/me`)).json()).owner) {
    await ctx.close(); ctx = await browser.newContext();
    const pass = readFileSync('.wrangler-dev-passphrase', 'utf8').trim();
    const r = await ctx.request.post(`${base}/api/auth/login`, { data: { passphrase: pass }, headers: { 'x-relay': '1', origin: base } });
    if (!r.ok()) throw new Error(`login ${r.status()}`);
    await ctx.storageState({ path: STATE });
  }
  const s = await ctx.storageState(); await ctx.close(); return s;
}
const storageState = await session();
const results = [];
const [part, parts] = args.includes('--part') ? args[args.indexOf('--part') + 1].split('/').map(Number) : [1, 1];
let seen = 0;
async function t(name, fn) {
  if (seen++ % parts !== part - 1) return;
  try { await fn(); results.push([name, 'pass']); console.log(`ok   ${name}`); }
  catch (e) { results.push([name, 'FAIL']); console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 4).join('\n     ')}`); }
}
// The opening sequence plays once per session; most checks start after it, as on a second open.
const skipOpening = () => { try { sessionStorage.setItem('relay:opening-seen', '1'); } catch {} };
const open = async (w, h, opts = {}) => {
  const { opening, ...rest } = opts;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, storageState, ...rest });
  if (!opening) await ctx.addInitScript(skipOpening);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
};
const ready = async (page) => { await page.waitForSelector('.cover .lead-title', { timeout: 15000 }); await page.waitForTimeout(300); };

await t('Today opens on the issue with date, last research time, count, lead and status (iPad landscape)', async () => {
  const { ctx, page, errors } = await open(1180, 820);
  await page.goto(`${base}/#/today`); await ready(page);
  const text = await page.locator('.cover').innerText();
  assert.match(text, /No\. 001/); assert.match(text, /Last successful research/); assert.match(text, /Research status/);
  assert.match(await page.locator('.count-btn .sr-only').innerText(), /^5 new discoveries/);
  assert.match(await page.locator('.lead-title').first().innerText(), /Model Hardware Standard/);
  assert.ok(await page.locator('.index').isVisible(), 'narrow index visible in landscape');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await t('tapping the number reveals the new discoveries', async () => {
  const { ctx, page } = await open(820, 1180);
  await page.goto(`${base}/#/today`); await ready(page);
  const btn = page.locator('.count-btn');
  assert.equal(await btn.getAttribute('aria-expanded'), 'false');
  await btn.tap();
  assert.equal(await btn.getAttribute('aria-expanded'), 'true');
  await page.waitForTimeout(450);
  assert.ok(await page.locator('#new-discoveries .row').first().isVisible());
  assert.equal(await page.locator('#new-discoveries .row').count(), 5);
  await ctx.close();
});

await t('the globe: a tap on the Earth opens the sources, a tap elsewhere cuts on, and the rail picks a domain', async () => {
  const { ctx, page, errors } = await open(820, 1180);
  await page.goto(`${base}/#/today`); await ready(page);
  await page.waitForSelector('.globe-wrap canvas[data-ready]', { timeout: 15000 });
  const world = page.locator('.world'), at = () => world.getAttribute('data-domain');
  await page.locator('.world-stop', { hasText: 'World' }).tap();
  await page.touchscreen.tap(...(await page.locator('.globe-wrap').boundingBox().then((b) => [b.x + b.width * 0.7, b.y + b.height * 0.4])));
  await page.waitForSelector('dialog.sheet[open]');
  assert.ok(await page.locator('dialog.sheet .source-list li').count() > 40);
  await page.locator('dialog.sheet .icon-btn').tap();
  await page.waitForTimeout(100);
  assert.equal(await page.locator('dialog.sheet[open]').count(), 0);
  await page.locator('.world-stop', { hasText: 'Space' }).tap();
  assert.equal(await at(), 'space');
  await page.touchscreen.tap(...(await page.locator('.globe-wrap').boundingBox().then((b) => [b.x + b.width * 0.7, b.y + b.height * 0.4])));
  await page.waitForFunction(() => document.querySelector('.world').dataset.domain === 'life', null, { timeout: 3000 });
  await page.locator('.world-actions .btn', { hasText: 'sources' }).tap();
  await page.waitForSelector('dialog.sheet[open]');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await t('the story deck swipes and the timeline picks a day', async () => {
  const { ctx, page } = await open(402, 874);
  await page.goto(`${base}/#/today`); await ready(page);
  const deck = page.locator('.deck'); await deck.scrollIntoViewIfNeeded();
  assert.match(await deck.locator('[role=status]').innerText(), /^1 of 5$/);
  await page.locator('.deck [aria-label="Next story"]').tap();
  await page.waitForFunction(() => document.querySelector('.deck [role=status]').textContent === '2 of 5', null, { timeout: 3000 });
  // A finger swipe across the deck moves on a story, and never changes volume.
  await deck.scrollIntoViewIfNeeded();
  const box = await page.locator('.deck-track').boundingBox();
  const cdp = await ctx.newCDPSession(page), y = box.y + 80;
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', 330);
  for (let k = 1; k <= 10; k++) { await touch('touchMove', 330 - k * 27); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForFunction(() => document.querySelector('.deck [role=status]').textContent === '3 of 5', null, { timeout: 3000 });
  assert.match(page.url(), /#\/today$/);
  const day = page.locator('.tl-now strong'), first = await day.innerText();
  await page.locator('.tl-range').focus(); await page.keyboard.press('ArrowLeft');
  assert.notEqual(await day.innerText(), first);
  assert.match(await page.locator('.tl-range').getAttribute('aria-valuetext'), /\d+ (story|stories), \d+ verified/);
  await ctx.close();
});

await t('articles expand in place and open as a page with every field', async () => {
  const { ctx, page } = await open(820, 1180);
  await page.goto(`${base}/#/today`); await ready(page);
  await page.waitForSelector('.tl-now');
  const row = page.locator('section .rows .row-btn').first();
  await row.scrollIntoViewIfNeeded(); await row.tap();
  await page.waitForTimeout(450);
  const body = page.locator('section .rows .row').first().locator('.article');
  assert.match(await body.innerText(), /What changed/);
  await page.goto(`${base}/#/article/${(await (await ctx.request.get(`${base}/api/edition/latest`)).json()).leads[0].id}`);
  await page.waitForSelector('.article.full');
  const a = await page.locator('.article.full').innerText();
  for (const f of ['Published', 'Status', 'Access', 'Hardware', 'What changed', 'Why it matters to you', 'Practical applications', 'One thing to try', 'Original sources']) assert.ok(a.includes(f), `missing ${f}`);
  assert.ok(await page.locator('.article.full .source-list a[target="_blank"]').count() >= 1);
  await ctx.close();
});

await t('volumes switch by spine, phone nav and horizontal swipe', async () => {
  const { ctx, page } = await open(402, 874);
  await page.goto(`${base}/#/today`); await ready(page);
  await page.locator('.phone-nav a', { hasText: 'Topics' }).tap();
  await page.waitForSelector('.theme-topics.volume');
  assert.match(page.url(), /#\/topics$/);
  // Swipe left (touch) from Topics -> Saved, using real touch events through CDP.
  const cdp = await ctx.newCDPSession(page);
  const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', 330, 400);
  for (let i = 1; i <= 8; i++) await touch('touchMove', 330 - i * 30, 404);
  await touch('touchEnd', 90, 404);
  await page.waitForTimeout(300);
  assert.match(page.url(), /#\/saved$/, `after swipe: ${page.url()}`);
  await ctx.close();
  const ipad = await open(1180, 820);
  await ipad.page.goto(`${base}/#/today`); await ready(ipad.page);
  await ipad.page.locator('.spine', { hasText: 'Saved' }).tap();
  await ipad.page.waitForSelector('.theme-saved.volume');
  await ipad.ctx.close();
});

await t('search finds items and filters narrow them', async () => {
  const { ctx, page } = await open(820, 1180);
  await page.goto(`${base}/#/search`);
  await page.locator('#q').fill('Godot');
  await page.waitForSelector('.rows .row');
  assert.match(await page.locator('.rows').innerText(), /Godot 4\.8/);
  await page.locator('#q').fill('');
  await page.locator('.chip', { hasText: 'Open source' }).tap();
  await page.waitForTimeout(600);
  const titles = await page.locator('.row-title').allInnerTexts();
  assert.ok(titles.length >= 2 && titles.every((x) => /Godot|Blender|Qwen/.test(x)), titles.join(' | '));
  await ctx.close();
});

await t('category pages show scan status, follow controls, filters and archive', async () => {
  const { ctx, page } = await open(820, 1180);
  await page.goto(`${base}/#/topics/comfyui`);
  await page.waitForFunction(() => /Scan failed/.test(document.querySelector('.cat-head')?.textContent ?? ''), null, { timeout: 8000 });
  assert.match(await page.locator('.cat-head').innerText(), /Scan failed/);
  await page.goto(`${base}/#/topics/game-dev`);
  await page.waitForSelector('.cat-head');
  assert.ok(await page.locator('.cat-head button', { hasText: /Follow/ }).count() === 1);
  await page.locator('.tab', { hasText: 'Daily archive' }).tap();
  await page.waitForSelector('.rows .row-btn');
  await ctx.close();
});

await t('assistant opens as a panel on iPad and a sheet on iPhone; an unconnected task shows the fallback, never an answer', async () => {
  const { ctx, page } = await open(1180, 820);
  await page.goto(`${base}/#/today`); await ready(page);
  await page.locator('.orb').tap();
  await page.waitForTimeout(450);
  const box = await page.locator('.assistant').boundingBox();
  assert.ok(box.x > 700 && box.height > 700, `panel at right: ${JSON.stringify(box)}`);
  await page.locator('#ask-input').fill('Which of today’s releases can I try for free?');
  await page.locator('.composer button[type="submit"]').tap();
  await page.waitForSelector('.turn .turn-q');
  const turn = await page.locator('.turn').last().innerText();
  assert.match(turn, /Failed|not connected/i);
  assert.ok(!/Answered/.test(turn));
  assert.ok(await page.locator('.turn').last().locator('text=Copy question with sources').count() === 1);
  assert.ok(await page.locator('.turn a[href="https://claude.ai/new"]').count() >= 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(450);
  assert.equal(await page.locator('.assistant').getAttribute('data-open'), 'false');
  await ctx.close();
  const phone = await open(402, 874);
  await phone.page.goto(`${base}/#/today`); await ready(phone.page);
  await phone.page.locator('.orb').tap(); await phone.page.waitForTimeout(450);
  const pb = await phone.page.locator('.assistant').boundingBox();
  assert.ok(pb.x === 0 && pb.width === 402 && pb.y > 50, `sheet at bottom: ${JSON.stringify(pb)}`);
  await phone.ctx.close();
});

const SIZES = [['ipad-portrait', 820, 1180], ['ipad-landscape', 1180, 820], ['iphone-portrait', 402, 874], ['iphone-landscape', 874, 402], ['split-half', 590, 820], ['split-third', 375, 820], ['split-two-thirds', 780, 820]];
await t('no horizontal overflow (long headlines included) at every size and split-view width', async () => {
  for (const [name, w, h] of SIZES) {
    const { ctx, page } = await open(w, h);
    for (const r of ['today', 'topics', 'article/' + (await (await ctx.request.get(`${base}/api/edition/latest`)).json()).leads[3].id, 'settings']) {
      await page.goto(`${base}/#/${r}`); await page.waitForTimeout(900);
      const o = await page.evaluate(() => {
        const sc = document.querySelector('.volume-scroll');
        return { doc: document.documentElement.scrollWidth - innerWidth, vol: sc ? sc.scrollWidth - sc.clientWidth : 0 };
      });
      assert.ok(o.doc <= 0 && o.vol <= 0, `${name} ${r}: overflow ${JSON.stringify(o)}`);
    }
    if (name.startsWith('split')) await page.goto(`${base}/#/today`).then(() => page.waitForTimeout(1200)).then(() => page.screenshot({ path: `${out}/${name}-today.png` }));
    await ctx.close();
  }
});

// A PC window has a mouse, no touch and classic scrollbars take room; `desk` layout starts at 1280 px.
const PC = [['laptop-small', 1280, 640], ['laptop', 1536, 730], ['full-hd', 1920, 950], ['1440p', 2560, 1300]];
await t('PC windows: no horizontal overflow on any page, with and without the assistant beside it', async () => {
  await Promise.all(PC.map(async ([name, w, h]) => {
    const { ctx, page } = await open(w, h, { hasTouch: false });
    const lead = (await (await ctx.request.get(`${base}/api/edition/latest`)).json()).leads[3].id;
    const measure = () => page.evaluate(() => {
      const sc = document.querySelector('.volume-scroll'), ix = document.querySelector('.index');
      return { doc: document.documentElement.scrollWidth - innerWidth, vol: sc.scrollWidth - sc.clientWidth, index: ix ? ix.scrollWidth - ix.clientWidth : 0 };
    });
    for (const r of ['today', 'topics', 'topics/llm', 'saved', `article/${lead}`, 'settings', 'search?q=claude', 'archive']) {
      await page.goto(`${base}/#/${r}`); await page.waitForTimeout(700);
      assert.ok(await page.locator('.shell.desk').count() === 1, `${name}: no PC layout`);
      const alone = await measure();
      await page.evaluate(() => document.activeElement?.blur()); // search opens ready to type in
      await page.keyboard.press('a');
      // The panel slides in; measure once it stands still.
      await page.waitForFunction(() => { const el = document.querySelector('.assistant'); return el.dataset.open === 'true' && !el.getAnimations().length && Math.round(el.getBoundingClientRect().right) === innerWidth; }, null, { timeout: 5000 });
      const beside = await measure();
      const [main, panel] = await Promise.all([page.locator('#main').boundingBox(), page.locator('.assistant').boundingBox()]);
      assert.ok(Math.abs(main.x + main.width - panel.x) <= 1, `${name} ${r}: the assistant covers the page (${main.x + main.width} vs ${panel.x})`);
      await page.keyboard.press('Escape'); await page.waitForTimeout(100);
      for (const o of [alone, beside]) assert.ok(o.doc <= 0 && o.vol <= 0 && o.index <= 0, `${name} ${r}: overflow ${JSON.stringify({ alone, beside })}`);
    }
    await ctx.close();
  }));
});

await t('PC front page: the stage stands beside the lead stories, and the mouse and arrow keys turn them', async () => {
  const { ctx, page, errors } = await open(1440, 900, { hasTouch: false });
  await page.goto(`${base}/#/today`); await ready(page);
  const [world, deck, index] = await Promise.all(['.world', '.deck', '.index'].map((s) => page.locator(s).boundingBox()));
  assert.ok(deck.x >= world.x + world.width && Math.abs(deck.y - world.y) < 4, 'lead stories are not beside the stage');
  assert.ok(world.y < 450 && index.x >= deck.x + deck.width, `front row at ${world.y}`);
  const at = (n) => page.waitForFunction((n) => document.querySelector('.deck [role=status]').textContent === `${n} of 5`, n, { timeout: 3000 });
  await page.keyboard.press('ArrowRight'); await at(2);
  await page.locator('.deck-list button').nth(3).click(); await at(4);
  assert.equal(await page.locator('.deck-list button[aria-current="true"]').count(), 1);
  await page.locator('.count-btn').click();
  await page.waitForFunction(() => { const r = document.querySelector('#new-discoveries .row')?.getBoundingClientRect(); return r && r.top >= 0 && r.top < innerHeight; }, null, { timeout: 3000 });
  assert.deepEqual(errors, []);
  await ctx.close();
  // The iPad keeps its own layout.
  for (const [w, h] of [[1180, 820], [820, 1180]]) {
    const ipad = await open(w, h);
    await ipad.page.goto(`${base}/#/today`); await ready(ipad.page);
    assert.equal(await ipad.page.locator('.shell.desk, .shell.roomy').count(), 0, `PC layout at ${w}x${h}`);
    assert.ok(!(await ipad.page.locator('.deck-list').isVisible()) && await ipad.page.locator('.deck-dots').isVisible());
    await ipad.ctx.close();
  }
});

await t('PC keyboard: volumes, lists beside their story, save, search, assistant, help and back', async () => {
  const { ctx, page, errors } = await open(1536, 864, { hasTouch: false });
  await page.goto(`${base}/#/today`); await ready(page);
  const key = async (k, ms = 250) => { await page.keyboard.press(k); await page.waitForTimeout(ms); };
  await key('2'); await page.waitForSelector('.cat-row'); assert.match(page.url(), /#\/topics$/);
  const [first, eighth] = await Promise.all([0, 7].map((i) => page.locator('.cat-row').nth(i).boundingBox()));
  assert.ok(eighth.x > first.x + first.width && Math.abs(eighth.y - first.y) < 2, 'volumes are not in two columns');
  await key('j'); await key('j'); await key('j'); await key('Enter');
  await page.waitForSelector('.split .pane h2'); assert.match(page.url(), /#\/topics\/llm$/);
  const title = () => page.locator('.pane h2').innerText(), one = await title();
  await key('j'); await key('j'); assert.notEqual(await title(), one, 'J did not move the reading pane');
  await page.locator('.split .row-btn').first().click(); assert.equal(await title(), one, 'a click did not open the story beside the list');
  const save = page.locator('.pane [data-save]'), was = await save.getAttribute('aria-pressed');
  await key('s'); assert.notEqual(await save.getAttribute('aria-pressed'), was, 'S did not save');
  await key('s'); assert.equal(await save.getAttribute('aria-pressed'), was);
  await key('a', 500); assert.equal(await page.locator('.assistant').getAttribute('data-open'), 'true');
  assert.ok(await page.locator('.scrim').evaluate((el) => getComputedStyle(el).pointerEvents === 'none'), 'the page is blocked');
  await page.keyboard.type('1/a?'); assert.equal(await page.locator('#ask-input').inputValue(), '1/a?'); assert.match(page.url(), /llm$/, 'typing set off a shortcut');
  await key('Escape', 450); assert.equal(await page.locator('.assistant').getAttribute('data-open'), 'false'); assert.match(page.url(), /llm$/, 'one Escape did two things');
  await key('?'); assert.ok(await page.locator('dialog.keys[open]').isVisible()); await key('2');
  await key('Escape'); assert.equal(await page.locator('dialog.keys').count(), 0); assert.match(page.url(), /llm$/);
  await key('Escape'); await page.waitForSelector('.cat-row'); assert.match(page.url(), /#\/topics$/);
  await key('/'); await page.waitForSelector('#q'); assert.ok(await page.locator('#q').evaluate((el) => el === document.activeElement), 'search is not ready to type in');
  // Space and Page Down scroll the page straight after a page change, without a click first.
  await page.locator('#q').blur(); await key('1'); await ready(page); await key('PageDown', 500);
  assert.ok(await page.locator('.volume-scroll').evaluate((el) => el.scrollTop > 200), 'Page Down did not scroll');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await t('touch targets are at least 44 px (buttons, tabs, chips, nav, rows)', async () => {
  const bad = [];
  for (const [name, w, h] of SIZES.slice(0, 4)) {
    const { ctx, page } = await open(w, h);
    for (const r of ['today', 'topics/game-dev', 'saved', 'settings', 'search']) {
      await page.goto(`${base}/#/${r}`); await page.waitForTimeout(900);
      const small = await page.evaluate(() => [...document.querySelectorAll('button, .btn, .chip, .tab, .icon-btn, .spine, .phone-nav a, .row-btn, .index-list a, .cat-row a, .orb, .switch, input, select')]
        .filter((el) => { const r = el.getBoundingClientRect(); const st = getComputedStyle(el); return r.width > 0 && st.visibility !== 'hidden' && !el.closest('[inert], .sr-only') && el.offsetParent !== null; })
        .map((el) => { const r = el.getBoundingClientRect(); return { el: el.className || el.tagName, text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; })
        .filter((x) => (x.h < 44 || x.w < 44) && !/switch/.test(x.el)));
      for (const s of small) bad.push(`${name} ${r}: ${s.el} "${s.text}" ${s.w}x${s.h}`);
    }
    await ctx.close();
  }
  assert.equal(bad.length, 0, [...new Set(bad)].slice(0, 12).join('\n'));
});

await t('palette contrast meets WCAG AA for text pairs used', async () => {
  const lum = (hex) => { const c = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const pairs = [['f1efe9', '101010', 4.5, 'ivory on charcoal'], ['8e8b84', '101010', 4.5, 'ash on charcoal'], ['f1efe9', '2a2b2d', 4.5, 'ivory on graphite'],
    ['b0aea8', '2a2b2d', 4.5, 'muted on graphite'], ['ee7d58', '2a2b2d', 4.5, 'ember soft on graphite'], ['e46a43', '2a2b2d', 3, 'ember marks on graphite'],
    ['e46a43', '101010', 4.5, 'ember on charcoal'], ['101010', 'e46a43', 4.5, 'charcoal on ember (badges)'], ['f1efe9', '93321a', 4.5, 'ivory on oxide (small buttons)'],
    ['93321a', 'f1efe9', 4.5, 'oxide on ivory'], ['101010', 'f1efe9', 4.5, 'charcoal on ivory'], ['5e5b55', 'f1efe9', 4.5, 'stone on ivory']];
  const fails = pairs.filter(([a, b, min]) => ratio(a, b) < min).map(([a, b, , n]) => `${n} ${ratio(a, b).toFixed(2)}`);
  assert.deepEqual(fails, []);
});

await t('opening: a shot per volume, then RELAY lands on the masthead and the sequence removes itself', async () => {
  const { ctx, page, errors } = await open(820, 1180, { opening: true });
  await page.goto(`${base}/#/today`);
  await page.waitForSelector('.opening', { timeout: 5000 });
  const seen = new Set(), titles = new Set();
  let coverDuringShots = false;
  const until = Date.now() + 20000;
  while (Date.now() < until) {
    const st = await page.evaluate(() => {
      const o = document.querySelector('.opening');
      return o ? { s: `${o.dataset.phase}:${o.dataset.shot}`, title: o.querySelector('.opening-name')?.textContent, cover: !!document.querySelector('.cover') } : null;
    });
    if (!st) break;
    seen.add(st.s); if (st.s.startsWith('shots')) { titles.add(st.title); if (st.cover) coverDuringShots = true; }
    await page.waitForTimeout(40);
  }
  for (let i = 1; i <= 15; i++) assert.ok(seen.has(`shots:${i}`), `shot ${i} not shown: ${[...seen]}`);
  for (const name of ['3D ART', 'GAME DEV', 'LLMs', 'COMFYUI', 'HIGGSFIELD', 'RADAR', 'SOURCES']) assert.ok(titles.has(name), `no title card for ${name}: ${[...titles]}`);
  assert.ok(!coverDuringShots, 'the cover rendered while the shots played');
  assert.ok([...seen].some((x) => x.startsWith('word')), 'word not shown');
  assert.equal(await page.locator('.opening').count(), 0, 'opening still on screen');
  await ready(page);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('masthead-word')).visibility), 'visible', 'masthead word left hidden');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.masthead')).backgroundColor), 'rgb(42, 43, 45)', 'masthead is not graphite');
  await page.reload(); await ready(page);
  assert.equal(await page.locator('.opening').count(), 0, 'played twice in one session');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await t('opening: a tap skips it at once', async () => {
  const { ctx, page } = await open(402, 874, { opening: true });
  await page.goto(`${base}/#/today`);
  await page.waitForSelector('.opening', { timeout: 5000 }); await page.waitForTimeout(700);
  await page.locator('.opening-skip').tap();
  await page.waitForSelector('.opening', { state: 'detached', timeout: 1500 });
  await ready(page);
  await ctx.close();
});

await t('reduced motion: no opening or page-open animation, content still reachable', async () => {
  const { ctx, page } = await open(820, 1180, { reducedMotion: 'reduce', opening: true });
  await page.goto(`${base}/#/today`); await ready(page);
  assert.equal(await page.locator('.opening').count(), 0, 'opening shown with reduced motion');
  await page.goto(`${base}/#/topics`); await page.waitForSelector('.cat-row');
  assert.equal(await page.locator('.page-enter').count(), 0);
  // Reduced motion still runs a 0.01 ms colour transition: wait for it to settle.
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.cat-row').closest('.theme-topics')).backgroundColor === 'rgb(42, 43, 45)', null, { timeout: 2000 })
    .catch(() => { throw new Error('Topics volume is not dark grey'); });
  assert.equal(await page.locator('.cat-row').count(), 14);
  await ctx.close();
});

await t('offline: the installed app reads the last downloaded edition and marks itself offline', async () => {
  const { ctx, page } = await open(820, 1180);
  await page.goto(`${base}/#/today`); await ready(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await ready(page);
  await page.waitForTimeout(1200);
  const aid = (await (await ctx.request.get(`${base}/api/edition/latest`)).json()).leads[1].id;
  await page.goto(`${base}/#/article/${aid}`); await page.waitForSelector('.article.full');
  await page.goto(`${base}/#/today`); await ready(page);
  await ctx.setOffline(true);
  await page.reload(); await ready(page);
  assert.match(await page.locator('.lead-title').first().innerText(), /Model Hardware Standard/);
  await page.goto(`${base}/#/article/${aid}`); await page.waitForSelector('.article.full');
  await page.goto(`${base}/#/settings`); await page.waitForTimeout(600);
  assert.match(await page.locator('body').innerText(), /Offline/);
  await ctx.close();
});

await t('without WebGL the globe and landscape fall back to static drawings', async () => {
  const b2 = await chromium.launch({ args: ['--disable-webgl', '--disable-webgl2', '--disable-3d-apis'] });
  const ctx = await b2.newContext({ viewport: { width: 820, height: 1180 }, storageState });
  await ctx.addInitScript(skipOpening);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/#/today`); await ready(page); await page.waitForTimeout(1500);
  assert.ok(await page.locator('.globe-wrap svg').count() >= 1, 'globe svg fallback');
  assert.ok(await page.locator('.terrain .terrain-fallback').count() >= 1, 'terrain fallback');
  assert.match(await page.locator('.lead-title').first().innerText(), /Model Hardware Standard/);
  assert.deepEqual(errors, []);
  await b2.close();
});

await t('manifest and icons are installable', async () => {
  const ctx = await browser.newContext();
  const m = await (await ctx.request.get(`${base}/manifest.webmanifest`)).json();
  assert.equal(m.display, 'standalone');
  for (const i of m.icons) assert.equal((await ctx.request.get(`${base}${i.src}`)).status(), 200, i.src);
  assert.equal((await ctx.request.get(`${base}/icons/apple-touch-icon.png`)).status(), 200);
  const sw = await ctx.request.get(`${base}/sw.js`);
  assert.equal(sw.status(), 200);
  await ctx.close();
});

await browser.close();
const failed = results.filter((r) => r[1] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} end-to-end checks passed (headless Chromium)`);
process.exit(failed.length ? 1 : 0);
