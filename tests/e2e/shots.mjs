// Screenshots of the running app at the four target viewports.
//   node tests/e2e/shots.mjs [--base http://127.0.0.1:8787] [--out tests/e2e/artifacts] [--routes today,topics]
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const base = opt('--base', 'http://127.0.0.1:8787');
const out = opt('--out', 'tests/e2e/artifacts');
const routes = opt('--routes', 'today,topics,topics/game-dev,saved,article,settings,search').split(',');
const scale = Number(opt('--scale', '1'));
const full = args.includes('--full');
const el = opt('--el', null);
const only = opt('--only', null);
mkdirSync(out, { recursive: true });
const VIEWPORTS = [['ipad-portrait', 820, 1180], ['ipad-landscape', 1180, 820], ['iphone-portrait', 402, 874], ['iphone-landscape', 874, 402]];
const pass = readFileSync('.wrangler-dev-passphrase', 'utf8').trim();
const browser = await chromium.launch();
// Reuse one session across runs: the login endpoint is rate limited (5 per 15 minutes).
const STATE = `${out}/.session.json`;
let ctx0 = existsSync(STATE) ? await browser.newContext({ storageState: STATE }) : await browser.newContext();
if (!(await (await ctx0.request.get(`${base}/api/auth/me`)).json()).owner) {
  await ctx0.close(); ctx0 = await browser.newContext();
  const r = await ctx0.request.post(`${base}/api/auth/login`, { data: { passphrase: pass }, headers: { 'x-relay': '1', origin: base } });
  if (!r.ok()) throw new Error(`login ${r.status()}`);
  await ctx0.storageState({ path: STATE });
}
const state = await ctx0.storageState();
const latest = await (await ctx0.request.get(`${base}/api/edition/latest`)).json();
const articleId = latest.leads[0]?.id;
for (const [name, w, h] of VIEWPORTS.filter((v) => !only || only.split(',').includes(v[0]))) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: true, storageState: state, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[${name}] pageerror`, e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error(`[${name}] console`, m.text()); });
  for (const route of routes) {
    const hash = route === 'article' ? `article/${articleId}` : route;
    await page.goto(`${base}/#/${hash}`);
    await page.waitForTimeout(1600);
    if (full) await page.addStyleTag({ content: '.shell{position:static!important;min-height:100vh} .volume,.volume-scroll{position:static!important;overflow:visible!important;height:auto!important} .spines,.index{position:sticky;top:0;height:100vh;align-self:start}' });
    const file = `${out}/${name}-${route.replace(/\//g, '_')}${el ? '-el' : ''}.png`;
    if (el) await page.locator(el).first().screenshot({ path: file });
    else await page.screenshot({ path: file, fullPage: full });
  }
  await ctx.close();
}
await browser.close();
console.log('done');
