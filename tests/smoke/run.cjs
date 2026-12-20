// Serves dist-smoke/ locally and drives it in headless Chromium.
// Uses the Playwright already installed in the cloud environment (no download).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../dist-smoke');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('SKIPPED: Playwright is not available here. Build verified only; browser checks untested.');
  process.exit(2);
}

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.join(root, url === '/' ? 'index.html' : url);
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const browser = await chromium.launch();
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 820, height: 1180 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => window.__smoke && window.__smoke.done, null, { timeout: 15000 });

    // Native scroll, as a touch user would produce, then let ScrollTrigger update.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight * 0.45));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__readScroll());

    const s = await page.evaluate(() => window.__smoke);
    const artifacts = path.resolve(__dirname, 'artifacts');
    fs.mkdirSync(artifacts, { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(artifacts, 'smoke.png') });

    console.log(`three r${s.versions.three}, gsap ${s.versions.gsap}`);
    for (const key of ['three', 'timeline', 'scrollTrigger']) {
      const r = s[key];
      console.log(`${r && r.ok ? 'PASS' : 'FAIL'}  ${key.padEnd(13)} ${r ? r.detail : 'no result'}`);
      if (!r || !r.ok) failed = true;
    }
    if (errors.length) { failed = true; console.log('Page errors:\n  ' + errors.join('\n  ')); }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failed ? 'SMOKE: FAILED' : 'SMOKE: ALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
