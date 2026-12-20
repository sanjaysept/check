// Free daily collector (the fallback when no Claude task runs, and a baseline
// when it does). Runs from cron in bounded batches: each tick fetches at most
// FEED_BATCH_SIZE due sources, so it stays within the Workers free-plan limits.
import type { Env } from './env.ts';
import type { CategoryId, ResearchItem } from '../../shared/schema.ts';
import { CATEGORIES } from '../../shared/categories.ts';
import { SOURCES, type SourceDef } from '../../shared/sources.ts';
import { fetchFeed, istDate, routeCategories, scoreEntry } from '../../shared/feeds.ts';
import { nowIso } from './http.ts';
import { getSetting, nextIssue, upsertItem } from './db.ts';

interface SourceRow {
  id: string; name: string; homepage: string; feed_url: string | null; fetch: string; categories: string;
  kind: string; reliability: string; release_filter: string; enabled: number; custom: number;
  etag: string | null; last_modified: string | null; last_guid: string | null; last_checked_at: string | null;
  last_ok_at: string | null; last_status: string | null; last_error: string | null; fail_count: number; next_attempt_at: string | null;
}

/** Insert registry sources that are not yet in D1 (keeps owner toggles). */
export async function syncRegistry(env: Env): Promise<void> {
  if (env.COLLECT_BUILTIN_SOURCES === 'false') return;
  const stmt = env.DB.prepare(`INSERT INTO sources (id, name, homepage, feed_url, fetch, categories, kind, reliability, release_filter)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
    ON CONFLICT (id) DO UPDATE SET name=excluded.name, homepage=excluded.homepage, feed_url=excluded.feed_url,
      fetch=excluded.fetch, categories=excluded.categories, kind=excluded.kind, reliability=excluded.reliability,
      release_filter=excluded.release_filter WHERE sources.custom = 0`);
  await env.DB.batch(SOURCES.map((s) => stmt.bind(s.id, s.name, s.homepage, s.feedUrl, s.fetch, JSON.stringify(s.categories), s.kind, s.reliability, s.releaseFilter ?? 'all')));
}

const toDef = (r: SourceRow): SourceDef => ({
  id: r.id, name: r.name, homepage: r.homepage, feedUrl: r.feed_url, fetch: r.fetch as SourceDef['fetch'],
  categories: JSON.parse(r.categories) as CategoryId[], kind: r.kind as SourceDef['kind'],
  reliability: r.reliability as SourceDef['reliability'], releaseFilter: r.release_filter as SourceDef['releaseFilter'],
});

/** Today's collection starts at 08:00 IST (02:30 UTC). */
export function collectionStart(now = Date.now()): string {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 2, 30);
  return new Date(now >= start ? start : start - 86400_000).toISOString();
}

export async function collectBatch(env: Env, opts: { force?: boolean; now?: number; fetchImpl?: typeof fetch } = {}) {
  const now = opts.now ?? Date.now();
  const start = collectionStart(now);
  const limit = Math.min(20, Math.max(1, Number(env.FEED_BATCH_SIZE ?? '8')));
  const builtinClause = env.COLLECT_BUILTIN_SOURCES === 'false' ? 'AND custom = 1' : '';
  const due = await env.DB.prepare(`SELECT * FROM sources WHERE enabled = 1 AND fetch != 'routine' AND feed_url IS NOT NULL ${builtinClause}
      AND (?3 = 1 OR last_checked_at IS NULL OR last_checked_at < ?1)
      AND (next_attempt_at IS NULL OR next_attempt_at <= ?2)
      ORDER BY last_checked_at IS NOT NULL, last_checked_at LIMIT ?4`)
    .bind(start, new Date(now).toISOString(), opts.force ? 1 : 0, limit).all<SourceRow>();
  if (!due.results.length) return { processed: 0, finalized: await finalizeDay(env, now) };

  const watch = await getSetting<string[]>(env.DB, 'watchlist', []);
  const edition = istDate(now);
  const runId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO runs (id, kind, edition_date, started_at, status) VALUES (?1, 'feed', ?2, ?3, 'running')").bind(runId, edition, nowIso()).run();
  const stats = { sources: 0, ok: 0, notModified: 0, failed: 0, inserted: 0, merged: 0, duplicates: 0 };

  await Promise.all(due.results.map(async (row) => {
    const src = toDef(row);
    stats.sources++;
    const outcome = await fetchFeed(src, { etag: row.etag, lastModified: row.last_modified }, { fetchImpl: opts.fetchImpl, timeoutMs: 8000, retries: 1 });
    const checkedAt = nowIso();
    if (outcome.status === 'error') {
      stats.failed++;
      const fails = row.fail_count + 1;
      // Back off 15m, 30m, 60m … capped at 6h; a later tick retries the same day.
      const next = new Date(now + Math.min(6 * 3600_000, 15 * 60_000 * 2 ** (fails - 1))).toISOString();
      await env.DB.prepare('UPDATE sources SET last_checked_at=?2, last_status=?3, last_error=?4, fail_count=?5, next_attempt_at=?6 WHERE id=?1')
        .bind(row.id, checkedAt, 'error', outcome.error, fails, next).run();
      return;
    }
    if (outcome.status === 'not-modified') stats.notModified++; else stats.ok++;
    // Checkpoint: only entries newer than the last guid we stored are considered.
    const fresh = [];
    for (const e of outcome.entries) {
      if (e.guid === row.last_guid) break;
      fresh.push(e);
    }
    for (const e of fresh.slice(0, 15)) {
      const item: ResearchItem = {
        title: e.title, canonicalUrl: e.url, categories: routeCategories(e, src),
        publishedAt: e.publishedAt, dateVerified: !!e.publishedAt, status: 'unverified',
        whatChanged: e.summary || e.title, whyItMatters: 'Not yet analysed.', practical: [], tryThis: null,
        hardware: null, pricing: src.kind === 'github' ? 'open-source' : 'unknown', runsLocally: null,
        sources: [{ url: e.url, title: src.name, kind: src.kind, reliability: src.reliability }], demos: [],
        significance: scoreEntry(e, src, watch, now),
      };
      const r = await upsertItem(env.DB, { item, origin: 'feed', summarized: false, editionDate: edition, sourceId: src.id });
      if (r.outcome === 'inserted') stats.inserted++; else if (r.outcome === 'merged') stats.merged++; else stats.duplicates++;
    }
    await env.DB.prepare(`UPDATE sources SET last_checked_at=?2, last_ok_at=?2, last_status=?3, last_error=NULL, fail_count=0,
        next_attempt_at=NULL, etag=COALESCE(?4, etag), last_modified=COALESCE(?5, last_modified), last_guid=COALESCE(?6, last_guid) WHERE id=?1`)
      .bind(row.id, checkedAt, outcome.status, outcome.etag, outcome.lastModified, outcome.entries[0]?.guid ?? null).run();
  }));

  await env.DB.prepare('UPDATE runs SET finished_at=?2, status=?3, stats=?4 WHERE id=?1')
    .bind(runId, nowIso(), stats.failed === 0 ? 'ok' : stats.failed === stats.sources ? 'failed' : 'partial', JSON.stringify(stats)).run();
  return { processed: due.results.length, stats };
}

/**
 * Once every due source has been attempted today, write the feed edition and the
 * per-category scan state. A research edition for the same day takes precedence.
 */
export async function finalizeDay(env: Env, now = Date.now()): Promise<boolean> {
  const date = istDate(now);
  const start = collectionStart(now);
  const key = `feed-finalized:${date}`;
  if (await getSetting<boolean>(env.DB, key, false)) return false;
  const pending = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sources WHERE enabled = 1 AND fetch != 'routine' AND feed_url IS NOT NULL
      AND (last_checked_at IS NULL OR last_checked_at < ?1)`).bind(start).first<{ n: number }>();
  if ((pending?.n ?? 0) > 0) return false;
  const rows = await env.DB.prepare("SELECT * FROM sources WHERE enabled = 1 AND fetch != 'routine' AND feed_url IS NOT NULL").all<SourceRow>();
  if (!rows.results.length) return false;

  const existing = await env.DB.prepare('SELECT origin FROM editions WHERE date = ?1').bind(date).first<{ origin: string }>();
  const checkedAt = nowIso();
  for (const c of CATEGORIES) {
    const srcs = rows.results.filter((r) => (JSON.parse(r.categories) as string[]).includes(c.id));
    const failed = srcs.filter((r) => r.last_status === 'error');
    const count = (await env.DB.prepare("SELECT COUNT(*) AS n FROM items WHERE edition_date = ?1 AND categories LIKE ?2 AND origin = 'feed'")
      .bind(date, `%"${c.id}"%`).first<{ n: number }>())?.n ?? 0;
    const state = srcs.length === 0 ? 'not-scanned' : failed.length === srcs.length ? 'failed' : count > 0 ? (failed.length ? 'partial' : 'updates') : failed.length ? 'partial' : 'quiet';
    const note = srcs.length === 0 ? 'No machine-readable feeds; covered only by the Claude research task.'
      : state === 'quiet' ? `All ${srcs.length} feeds checked; nothing new.`
      : failed.length ? `${failed.length} of ${srcs.length} feeds failed.` : `${count} new feed entries, not yet analysed.`;
    // Never overwrite a research task's scan with the collector's.
    await env.DB.prepare(`INSERT INTO category_scans (edition_date, category, state, note, failed_sources, item_count, checked_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT (edition_date, category) DO NOTHING`)
      .bind(date, c.id, state, note, JSON.stringify(failed.map((f) => f.name)), count, checkedAt).run();
  }
  if (!existing) {
    const issue = await nextIssue(env.DB, date);
    const lead = await env.DB.prepare("SELECT id FROM items WHERE edition_date = ?1 AND origin = 'feed' ORDER BY significance DESC LIMIT 5").bind(date).all<{ id: string }>();
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM items WHERE edition_date = ?1 AND origin = 'feed'").bind(date).first<{ n: number }>())?.n ?? 0;
    const allFailed = rows.results.every((r) => r.last_status === 'error');
    await env.DB.prepare(`INSERT INTO editions (date, issue, published_at, model, origin, status, lead_ids, new_count, notes)
        VALUES (?1, ?2, ?3, 'feed-collector (unsummarised)', 'feed', ?4, ?5, ?6, ?7)`)
      .bind(date, issue, checkedAt, allFailed ? 'failed' : 'partial', JSON.stringify(lead.results.map((r) => r.id)), n,
        'Collected from public feeds. Entries are unsummarised until the Claude research task analyses them.').run();
  }
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?1, 'true') ON CONFLICT (key) DO NOTHING").bind(key).run();
  return true;
}
