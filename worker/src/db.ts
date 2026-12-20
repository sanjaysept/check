import type { CategoryStatus, Edition, Hardware, Item, ResearchItem, SourceRef } from '../../shared/schema.ts';
import { canonicalUrl, itemId, plainText, similarTitles } from '../../shared/feeds.ts';
import { nowIso } from './http.ts';

const parse = <T>(s: string | null | undefined, fallback: T): T => {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
};

export interface ItemRow {
  id: string; canonical_url: string; title: string; categories: string; primary_category: string;
  published_at: string | null; date_verified: number; status: string; summarized: number;
  what_changed: string | null; why_it_matters: string | null; practical: string; try_this: string | null;
  hardware: string | null; pricing: string; runs_locally: number | null; fits_gpu: string;
  sources: string; demos: string; significance: number; origin: string; edition_date: string;
  first_seen_at: string; read_at?: string | null; saved_at?: string | null; read_later_at?: string | null;
}

export const ITEM_SELECT = `SELECT i.*, s.read_at, s.saved_at, s.read_later_at
  FROM items i LEFT JOIN item_state s ON s.item_id = i.id`;

export function mapItem(r: ItemRow): Item {
  return {
    id: r.id,
    title: r.title,
    canonicalUrl: r.canonical_url,
    categories: parse(r.categories, []),
    publishedAt: r.published_at,
    dateVerified: !!r.date_verified,
    status: r.status as Item['status'],
    summarized: !!r.summarized,
    whatChanged: r.what_changed,
    whyItMatters: r.why_it_matters,
    practical: parse(r.practical, []),
    tryThis: r.try_this,
    hardware: parse<Hardware | null>(r.hardware, null),
    pricing: r.pricing as Item['pricing'],
    runsLocally: r.runs_locally == null ? null : !!r.runs_locally,
    sources: parse<SourceRef[]>(r.sources, []),
    demos: parse<SourceRef[]>(r.demos, []),
    significance: r.significance,
    origin: r.origin as Item['origin'],
    editionDate: r.edition_date,
    firstSeenAt: r.first_seen_at,
    read: !!r.read_at,
    saved: !!r.saved_at,
    readLater: !!r.read_later_at,
  };
}

export interface UpsertInput {
  item: ResearchItem;
  origin: Item['origin'];
  summarized: boolean;
  editionDate: string;
  sourceId?: string | null;
}

export type UpsertResult = { id: string; outcome: 'inserted' | 'merged' | 'duplicate' | 'rejected'; reason?: string };

async function indexFts(db: D1Database, id: string, title: string, what: string | null, why: string | null, body: string): Promise<void> {
  const existing = await db.prepare('SELECT rowid FROM items_fts_map WHERE item_id = ?1').bind(id).first<{ rowid: number }>();
  if (existing) {
    // Contentless FTS5 rows cannot be updated in place: delete with the special command needs old values,
    // so we keep a fresh rowid per update and drop the old mapping.
    await db.prepare('DELETE FROM items_fts_map WHERE rowid = ?1').bind(existing.rowid).run();
  }
  const ins = await db.prepare('INSERT INTO items_fts (title, what_changed, why_it_matters, body) VALUES (?1, ?2, ?3, ?4)')
    .bind(title, what ?? '', why ?? '', body).run();
  await db.prepare('INSERT INTO items_fts_map (rowid, item_id) VALUES (?1, ?2)').bind(ins.meta.last_row_id, id).run();
}

/**
 * Insert or merge one item. Identity is the canonical URL. A near-identical title
 * from the last three days (any category) is merged into the existing item, so one
 * story never appears twice across categories. Researched analysis overrides a raw
 * feed entry; a raw feed entry never overwrites researched analysis.
 */
export async function upsertItem(db: D1Database, input: UpsertInput): Promise<UpsertResult> {
  const { item } = input;
  const canonical = canonicalUrl(item.canonicalUrl);
  if (!canonical) return { id: '', outcome: 'rejected', reason: 'invalid canonical URL' };
  const now = nowIso();
  let id = await itemId(canonical);
  let existing = await db.prepare('SELECT * FROM items WHERE id = ?1').bind(id).first<ItemRow>();

  if (!existing) {
    const since = new Date(Date.now() - 3 * 86400_000).toISOString();
    const recent = await db.prepare('SELECT * FROM items WHERE first_seen_at >= ?1 ORDER BY first_seen_at DESC LIMIT 400').bind(since).all<ItemRow>();
    const twin = recent.results.find((r) => similarTitles(r.title, item.title));
    if (twin) { existing = twin; id = twin.id; }
  }

  const sources = dedupeRefs([...(existing ? parse<SourceRef[]>(existing.sources, []) : []), ...item.sources]);
  const categories = [...new Set([...(existing ? parse<string[]>(existing.categories, []) : []), ...item.categories])].slice(0, 4);
  const hardware = item.hardware ? JSON.stringify(item.hardware) : null;
  const fits = item.hardware?.fitsOwnerGpu ?? 'unknown';
  const body = [item.practical.join(' '), item.tryThis ?? '', item.hardware?.summary ?? '', sources.map((s) => s.title).join(' ')].join(' ');

  if (!existing) {
    await db.prepare(`INSERT INTO items (id, canonical_url, title, title_norm, categories, primary_category, published_at,
        date_verified, status, summarized, what_changed, why_it_matters, practical, try_this, hardware, pricing,
        runs_locally, fits_gpu, sources, demos, significance, origin, edition_date, source_id, first_seen_at, updated_at)
      VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?25)`)
      .bind(id, canonical, item.title, item.title.toLowerCase(), JSON.stringify(categories), categories[0],
        item.publishedAt, item.dateVerified ? 1 : 0, item.status, input.summarized ? 1 : 0,
        input.summarized ? item.whatChanged : null, input.summarized ? item.whyItMatters : null,
        JSON.stringify(item.practical), item.tryThis, hardware, item.pricing,
        item.runsLocally == null ? null : item.runsLocally ? 1 : 0, fits,
        JSON.stringify(sources), JSON.stringify(item.demos), item.significance, input.origin,
        input.editionDate, input.sourceId ?? null, now)
      .run();
    await indexFts(db, id, item.title, input.summarized ? item.whatChanged : plainText(item.whatChanged, 600), input.summarized ? item.whyItMatters : null, body);
    return { id, outcome: 'inserted' };
  }

  // Fixture data is never merged into genuine items and vice versa.
  if ((existing.origin === 'fixture') !== (input.origin === 'fixture')) return { id, outcome: 'rejected', reason: 'fixture/genuine collision' };

  if (input.summarized && (!existing.summarized || input.origin === 'research')) {
    await db.prepare(`UPDATE items SET title=?2, title_norm=?3, categories=?4, published_at=COALESCE(?5, published_at),
        date_verified=MAX(date_verified, ?6), status=?7, summarized=1, what_changed=?8, why_it_matters=?9, practical=?10,
        try_this=?11, hardware=?12, pricing=?13, runs_locally=?14, fits_gpu=?15, sources=?16, demos=?17,
        significance=MAX(significance, ?18), origin=CASE WHEN origin='feed' THEN ?19 ELSE origin END, updated_at=?20
      WHERE id=?1`)
      .bind(id, item.title, item.title.toLowerCase(), JSON.stringify(categories), item.publishedAt, item.dateVerified ? 1 : 0,
        item.status, item.whatChanged, item.whyItMatters, JSON.stringify(item.practical), item.tryThis, hardware,
        item.pricing, item.runsLocally == null ? null : item.runsLocally ? 1 : 0, fits, JSON.stringify(sources),
        JSON.stringify(item.demos), item.significance, input.origin, now)
      .run();
    await indexFts(db, id, item.title, item.whatChanged, item.whyItMatters, body);
    return { id, outcome: 'merged' };
  }

  const changed = categories.length !== parse<string[]>(existing.categories, []).length
    || sources.length !== parse<SourceRef[]>(existing.sources, []).length;
  if (changed) {
    await db.prepare('UPDATE items SET categories=?2, sources=?3, updated_at=?4 WHERE id=?1')
      .bind(id, JSON.stringify(categories), JSON.stringify(sources), now).run();
    return { id, outcome: 'merged' };
  }
  return { id, outcome: 'duplicate' };
}

function dedupeRefs(refs: SourceRef[]): SourceRef[] {
  const seen = new Map<string, SourceRef>();
  for (const r of refs) {
    const c = canonicalUrl(r.url);
    if (c && !seen.has(c)) seen.set(c, { ...r, url: c });
  }
  return [...seen.values()].slice(0, 10);
}

export async function nextIssue(db: D1Database, date: string): Promise<number> {
  const existing = await db.prepare('SELECT issue FROM editions WHERE date = ?1').bind(date).first<{ issue: number }>();
  if (existing) return existing.issue;
  const max = await db.prepare('SELECT MAX(issue) AS m FROM editions').first<{ m: number | null }>();
  return (max?.m ?? 0) + 1;
}

interface EditionRow {
  date: string; issue: number; published_at: string; model: string; origin: string; status: string;
  lead_ids: string; new_count: number; suggested: string; notes: string;
}

export async function loadEdition(db: D1Database, date: string): Promise<Edition | null> {
  const row = await db.prepare('SELECT * FROM editions WHERE date = ?1').bind(date).first<EditionRow>();
  if (!row) return null;
  const scans = await db.prepare('SELECT * FROM category_scans WHERE edition_date = ?1').bind(date)
    .all<{ category: string; state: string; note: string; failed_sources: string; item_count: number; checked_at: string }>();
  return {
    date: row.date,
    issue: row.issue,
    publishedAt: row.published_at,
    model: row.model,
    origin: row.origin as Edition['origin'],
    status: row.status as Edition['status'],
    leadIds: parse(row.lead_ids, []),
    newCount: row.new_count,
    suggestedCategories: parse(row.suggested, []),
    notes: row.notes,
    scans: scans.results.map((s): CategoryStatus => ({
      id: s.category as CategoryStatus['id'],
      state: s.state as CategoryStatus['state'],
      note: s.note,
      checkedAt: s.checked_at,
      itemCount: s.item_count,
      failedSources: parse(s.failed_sources, []),
    })),
  };
}

export async function getSetting<T>(db: D1Database, key: string, fallback: T): Promise<T> {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?1').bind(key).first<{ value: string }>();
  return row ? parse<T>(row.value, fallback) : fallback;
}

export async function putSetting(db: D1Database, key: string, value: unknown): Promise<void> {
  await db.prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .bind(key, JSON.stringify(value)).run();
}

export async function addNotification(db: D1Database, kind: string, title: string, body: string, link: string | null): Promise<void> {
  await db.prepare('INSERT INTO notifications (id, kind, title, body, link, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(crypto.randomUUID(), kind, title.slice(0, 200), body.slice(0, 500), link, nowIso()).run();
}
