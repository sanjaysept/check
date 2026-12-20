// Load a seed edition into a RELAY Worker and optionally export the static preview data.
//   node scripts/seed.mjs [research/seed/2026-12-20.json] [--export] [--base http://127.0.0.1:8787]
// Reads INGEST_TOKEN from .dev.vars and the owner passphrase from .wrangler-dev-passphrase (both git-ignored).
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const args = process.argv.slice(2);
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'http://127.0.0.1:8787';
const file = args.find((a) => a.endsWith('.json')) ?? `research/seed/${readdirSync('research/seed').filter((f) => f.endsWith('.json')).sort().pop()}`;
const vars = Object.fromEntries(readFileSync('.dev.vars', 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

const sub = JSON.parse(readFileSync(file, 'utf8'));
const res = await fetch(`${base}/api/ingest/edition`, {
  method: 'POST', headers: { authorization: `Bearer ${vars.INGEST_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(sub),
});
const out = await res.json();
if (!res.ok) { console.error(res.status, JSON.stringify(out, null, 2)); process.exit(1); }
console.log(`ingested ${file}: status=${out.status} stats=${JSON.stringify(out.stats)}`);

if (args.includes('--export')) {
  const pass = readFileSync('.wrangler-dev-passphrase', 'utf8').trim();
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-relay': '1', origin: base }, body: JSON.stringify({ passphrase: pass }) });
  if (!login.ok) { console.error('login failed', login.status); process.exit(1); }
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const get = async (p) => (await fetch(`${base}${p}`, { headers: { cookie } })).json();
  const latest = await get('/api/edition/latest');
  const { items } = await get(`/api/items?edition=${latest.edition.date}&limit=100`);
  const strip = (it) => ({ ...it, read: false, saved: false, readLater: false });
  writeFileSync('public/data/preview.json', JSON.stringify({
    generatedAt: new Date().toISOString(),
    note: 'Static preview of the seed edition, compiled in a build session. Saving and read state stay on this device.',
    edition: latest.edition, leads: latest.leads.map(strip), items: items.map(strip), lastSuccessfulRun: latest.lastSuccessfulRun,
  }, null, 1) + '\n');
  console.log(`exported public/data/preview.json (${items.length} items)`);
}
