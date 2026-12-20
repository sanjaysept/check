// Live-check every feed in the registry and print a status table.
// Usage: NODE_USE_ENV_PROXY=1 node scripts/test-sources.ts [--json out.json]
import { writeFileSync } from 'node:fs';
import { SOURCES } from '../shared/sources.ts';
import { fetchFeed } from '../shared/feeds.ts';

const rows: Record<string, unknown>[] = [];
const feeds = SOURCES.filter((s) => s.fetch !== 'routine');
await Promise.all(feeds.map(async (s) => {
  const r = await fetchFeed(s, { etag: null, lastModified: null }, { retries: 0, timeoutMs: 15000 });
  rows.push({ id: s.id, status: r.status, http: r.httpStatus, entries: r.entries.length, newest: r.entries[0]?.publishedAt ?? null, error: r.error });
}));
rows.sort((a, b) => String(a.id).localeCompare(String(b.id)));
for (const r of rows) console.log(`${String(r.status).padEnd(6)} ${String(r.http ?? '-').padEnd(4)} ${String(r.id).padEnd(22)} entries=${String(r.entries).padEnd(3)} newest=${r.newest ?? '-'} ${r.error ?? ''}`);
console.log(`\n${rows.filter((r) => r.status === 'ok').length}/${rows.length} feeds reachable from this environment; ${SOURCES.length - feeds.length} routine-only sources not machine-checked.`);
const i = process.argv.indexOf('--json');
if (i > 0) writeFileSync(process.argv[i + 1]!, JSON.stringify({ at: new Date().toISOString(), rows }, null, 2));
