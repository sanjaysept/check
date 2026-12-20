// Validate a research edition before posting it to RELAY.
//   node scripts/validate-edition.ts edition.json
// Exit 0 when valid (prints a summary); exit 1 with readable errors otherwise.
import { readFileSync } from 'node:fs';
import { EditionSubmission } from '../shared/schema.ts';
import { CATEGORY_IDS } from '../shared/categories.ts';
import { canonicalUrl } from '../shared/feeds.ts';

const file = process.argv[2];
if (!file) { console.error('usage: node scripts/validate-edition.ts <edition.json>'); process.exit(1); }
let raw: unknown;
try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`Not valid JSON: ${(e as Error).message}`); process.exit(1); }
const r = EditionSubmission.safeParse(raw);
if (!r.success) {
  for (const i of r.error.issues) console.error(`${i.path.join('.') || '(root)'}: ${i.message}`);
  process.exit(1);
}
const sub = r.data;
const problems: string[] = [];
const seen = new Set<string>();
for (const it of [...sub.items, ...sub.rumors]) {
  const c = canonicalUrl(it.canonicalUrl);
  if (!c) problems.push(`bad canonicalUrl: ${it.canonicalUrl}`);
  else if (seen.has(c)) problems.push(`duplicate item: ${c}`);
  else seen.add(c);
  if (it.dateVerified && !it.publishedAt) problems.push(`dateVerified without publishedAt: ${it.title}`);
  if (it.status !== 'unverified' && it.status !== 'rumor' && !it.sources.some((s) => s.reliability === 'primary')) problems.push(`no primary source for a ${it.status} item: ${it.title}`);
}
const missing = CATEGORY_IDS.filter((c) => !sub.scans.some((s) => s.category === c));
if (missing.length) problems.push(`scans missing for: ${missing.join(', ')}`);
if (sub.lead.length > 5) problems.push('more than five leads');
if (problems.length) { for (const p of problems) console.error(p); process.exit(1); }
console.log(`valid: ${sub.items.length} items, ${sub.rumors.length} rumours, ${sub.scans.length} scans, ${sub.lead.length} leads`);
