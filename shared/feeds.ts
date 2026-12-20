// Pure feed-collection helpers shared by the Worker cron and Node scripts.
// Everything external is treated as untrusted: text is stripped of markup and
// length-capped, URLs are validated and canonicalised.
import { XMLParser } from 'fast-xml-parser';
import { CATEGORIES } from './categories.ts';
import type { SourceDef } from './sources.ts';
import type { CategoryId } from './schema.ts';

export interface FeedEntry {
  sourceId: string;
  guid: string;
  title: string;
  url: string;
  publishedAt: string | null;
  summary: string;
}

const TRACKING = /^(utm_[a-z]+|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|igshid|si|s|feature)$/i;

/** Canonical form used for identity and duplicate detection. */
export function canonicalUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  u.protocol = 'https:';
  u.hash = '';
  u.username = '';
  u.password = '';
  u.hostname = u.hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.)/, '');
  if (u.hostname === 'twitter.com') u.hostname = 'x.com';
  if (u.hostname === 'youtu.be') {
    const id = u.pathname.slice(1);
    u.hostname = 'youtube.com';
    u.pathname = '/watch';
    u.search = id ? `?v=${id}` : '';
  }
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  u.searchParams.sort();
  if (u.hostname === 'arxiv.org') u.pathname = u.pathname.replace(/^\/(pdf|html)\//, '/abs/').replace(/v\d+$/, '').replace(/\.pdf$/, '');
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
  return u.toString();
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stable 32-hex id for an item, from its canonical URL. */
export async function itemId(canonical: string): Promise<string> {
  return (await sha256Hex(canonical)).slice(0, 32);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Strip markup and collapse whitespace. Output is plain text only. */
export function plainText(input: unknown, max = 600): string {
  const s = typeof input === 'string' ? input : input == null ? '' : String((input as { '#text'?: unknown })['#text'] ?? '');
  // Feeds often entity-encode their HTML, so decode first, then strip markup, then decode what remains.
  const stripTags = (t: string) => t
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(stripTags(decodeEntities(stripTags(s))))
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function decodeEntities(t: string): string {
  return t.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function toIso(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const d = new Date(v.trim());
  if (Number.isNaN(d.getTime())) return null;
  // Reject dates far in the future: an unverifiable date is worse than none.
  if (d.getTime() > Date.now() + 36 * 3600_000) return null;
  return d.toISOString();
}

const asArray = <T>(v: T | T[] | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  processEntities: false,
  htmlEntities: false,
  trimValues: true,
  // Guard against entity-expansion tricks; feeds don't need DTDs.
  allowBooleanAttributes: true,
});

/** Parse RSS 2.0, RSS 1.0 (RDF) or Atom. Throws on non-feed input. */
export function parseFeed(xml: string, sourceId: string, maxEntries = 30): FeedEntry[] {
  if (xml.length > 3_000_000) throw new Error('feed too large');
  if (/<!ENTITY/i.test(xml)) throw new Error('feed declares entities');
  const doc = parser.parse(xml) as Record<string, any>;
  const out: FeedEntry[] = [];
  if (doc.feed) {
    for (const e of asArray(doc.feed.entry).slice(0, maxEntries)) {
      const links = asArray(e.link) as Array<Record<string, string> | string>;
      const alt = links.find((l) => typeof l === 'object' && (!l['@rel'] || l['@rel'] === 'alternate'));
      const href = typeof alt === 'object' ? alt['@href'] : typeof links[0] === 'string' ? links[0] : (links[0] as Record<string, string> | undefined)?.['@href'];
      const url = href ? canonicalUrl(href) : null;
      if (!url) continue;
      out.push({
        sourceId,
        guid: plainText(e.id, 300) || url,
        title: plainText(e.title, 220),
        url,
        publishedAt: toIso(e.published) ?? toIso(e.updated),
        summary: plainText(e.summary ?? e.content, 600),
      });
    }
  } else if (doc.rss?.channel || doc['rdf:RDF']) {
    const items = doc.rss?.channel ? asArray(doc.rss.channel.item) : asArray(doc['rdf:RDF'].item);
    for (const e of items.slice(0, maxEntries)) {
      const url = canonicalUrl(plainText(e.link, 2048) || plainText(e.guid, 2048));
      if (!url) continue;
      out.push({
        sourceId,
        guid: plainText(e.guid, 300) || url,
        title: plainText(e.title, 220),
        url,
        publishedAt: toIso(e.pubDate) ?? toIso(e['dc:date']),
        summary: plainText(e.description ?? e['content:encoded'], 600),
      });
    }
  } else {
    throw new Error('not an RSS or Atom document');
  }
  return out.filter((e) => e.title.length > 0);
}

/** GitHub release feeds: skip nightlies/pre-releases when asked. */
export function keepRelease(e: FeedEntry, src: SourceDef): boolean {
  if (src.kind !== 'github' || src.releaseFilter === 'all') return true;
  return !/\b(nightly|alpha|beta|rc\d*|dev\d*|pre-?release|snapshot|canary)\b/i.test(e.title + ' ' + e.guid)
    && !/-(alpha|beta|rc)/i.test(e.url);
}

/** Route an entry to categories: the source's own, plus keyword matches. */
export function routeCategories(e: FeedEntry, src: SourceDef): CategoryId[] {
  const text = `${e.title} ${e.summary}`.toLowerCase();
  const set = new Set<CategoryId>(src.categories);
  for (const c of CATEGORIES) {
    if (set.size >= 3) break;
    if (c.keywords.some((k) => k.length > 3 && text.includes(k))) set.add(c.id as CategoryId);
  }
  return [...set].slice(0, 4);
}

const OWNER_TERMS = ['unreal', 'blender', 'houdini', 'procedural', 'pcg', 'nanite', 'environment', 'vram', 'local', 'gguf', 'agent', 'mcp', 'three.js', 'webgpu', 'gsap', 'comfyui', 'rtx', 'cuda'];

/** Heuristic significance for unsummarised feed items (0–100). */
export function scoreEntry(e: FeedEntry, src: SourceDef, watch: string[] = [], now = Date.now()): number {
  let s = { primary: 40, established: 32, community: 18, unknown: 15 }[src.reliability];
  const text = `${e.title} ${e.summary}`.toLowerCase();
  if (src.kind === 'github') {
    const m = e.title.match(/v?(\d+)\.(\d+)(?:\.(\d+))?/);
    if (m) s += m[3] === undefined || m[3] === '0' ? (m[2] === '0' ? 22 : 12) : 2;
  }
  s += Math.min(18, OWNER_TERMS.filter((t) => text.includes(t)).length * 6);
  s += Math.min(20, watch.filter((w) => text.includes(w)).length * 10);
  if (e.publishedAt) {
    const ageH = (now - Date.parse(e.publishedAt)) / 3600_000;
    s += ageH < 30 ? 10 : ageH < 72 ? 4 : -6;
  } else {
    s -= 8;
  }
  return Math.max(0, Math.min(100, Math.round(s)));
}

const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'for', 'to', 'in', 'on', 'with', 'is', 'now', 'new', 'release', 'released', 'v']);
function tokens(title: string): Set<string> {
  return new Set(title.toLowerCase().replace(/[^a-z0-9.\s]/g, ' ').split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t)));
}

/** True when two titles describe the same story (Jaccard over content words). */
export function similarTitles(a: string, b: string, threshold = 0.75): boolean {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size < 3 || tb.size < 3) return false;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter) >= threshold;
}

export interface FetchOutcome {
  status: 'ok' | 'not-modified' | 'error';
  httpStatus: number | null;
  entries: FeedEntry[];
  etag: string | null;
  lastModified: string | null;
  error: string | null;
  attempts: number;
}

/** Fetch one feed with timeout, conditional headers and bounded retries. */
export async function fetchFeed(
  src: SourceDef,
  checkpoint: { etag: string | null; lastModified: string | null },
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number; retries?: number; url?: string } = {},
): Promise<FetchOutcome> {
  const f = opts.fetchImpl ?? fetch;
  const url = opts.url ?? src.feedUrl;
  if (!url) return { status: 'error', httpStatus: null, entries: [], etag: null, lastModified: null, error: 'no feed url', attempts: 0 };
  const retries = opts.retries ?? 2;
  let lastErr = 'unknown error';
  let lastStatus: number | null = null;
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 10_000);
    try {
      const headers: Record<string, string> = {
        'user-agent': 'RELAY-feed-collector/1.0 (private reader)',
        accept: 'application/atom+xml, application/rss+xml, application/xml;q=0.9, text/xml;q=0.8',
      };
      if (checkpoint.etag) headers['if-none-match'] = checkpoint.etag;
      if (checkpoint.lastModified) headers['if-modified-since'] = checkpoint.lastModified;
      const res = await f(url, { headers, signal: ctrl.signal, redirect: 'follow' });
      lastStatus = res.status;
      if (res.status === 304) {
        return { status: 'not-modified', httpStatus: 304, entries: [], etag: checkpoint.etag, lastModified: checkpoint.lastModified, error: null, attempts: attempt };
      }
      if (res.status === 429 || res.status >= 500) {
        lastErr = `HTTP ${res.status}`;
      } else if (!res.ok) {
        // 4xx other than 429 will not improve on retry.
        return { status: 'error', httpStatus: res.status, entries: [], etag: null, lastModified: null, error: `HTTP ${res.status}`, attempts: attempt };
      } else {
        const text = await res.text();
        const entries = parseFeed(text, src.id).filter((e) => keepRelease(e, src));
        return {
          status: 'ok', httpStatus: res.status, entries,
          etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified'),
          error: null, attempts: attempt,
        };
      }
    } catch (err) {
      lastErr = err instanceof Error ? (err.name === 'AbortError' ? 'timeout' : err.message) : String(err);
      if (/not an RSS|entities|too large/.test(lastErr)) {
        return { status: 'error', httpStatus: lastStatus, entries: [], etag: null, lastModified: null, error: lastErr, attempts: attempt };
      }
    } finally {
      clearTimeout(timer);
    }
    if (attempt <= retries) await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
  }
  return { status: 'error', httpStatus: lastStatus, entries: [], etag: null, lastModified: null, error: lastErr, attempts: retries + 1 };
}

/** IST calendar date (YYYY-MM-DD) for a timestamp. Editions are keyed by it. */
export function istDate(ms = Date.now()): string {
  return new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
}
