// Daily edition ingestion (Workflow A). The research task posts one validated
// EditionSubmission; a previous edition is never replaced by a failed run.
import type { Env } from './env.ts';
import type { EditionSubmission } from '../../shared/schema.ts';
import { CATEGORIES } from '../../shared/categories.ts';
import { canonicalUrl, istDate, itemId } from '../../shared/feeds.ts';
import { HttpError, nowIso } from './http.ts';
import { addNotification, getSetting, loadEdition, nextIssue, upsertItem, type UpsertResult } from './db.ts';
import { sendPushToAll } from './push.ts';

export async function ingestEdition(env: Env, sub: EditionSubmission, origin: 'research' | 'seed' | 'fixture' = 'research') {
  const today = istDate();
  const earliest = istDate(Date.now() - 8 * 86400_000);
  const latest = istDate(Date.now() + 86400_000);
  if (origin === 'research' && (sub.editionDate < earliest || sub.editionDate > latest)) {
    throw new HttpError(422, 'validation_failed', `editionDate must be between ${earliest} and ${latest}.`);
  }
  const runId = crypto.randomUUID();
  const startedAt = nowIso();
  await env.DB.prepare('INSERT INTO runs (id, kind, edition_date, started_at, status) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(runId, origin === 'research' ? 'routine' : 'seed', sub.editionDate, startedAt, 'running').run();

  const results: (UpsertResult & { url: string })[] = [];
  for (const item of sub.items) {
    results.push({ ...(await upsertItem(env.DB, { item, origin, summarized: true, editionDate: sub.editionDate })), url: item.canonicalUrl });
  }
  for (const item of sub.rumors) {
    results.push({ ...(await upsertItem(env.DB, { item: { ...item, status: 'rumor' }, origin, summarized: true, editionDate: sub.editionDate })), url: item.canonicalUrl });
  }

  const leadIds: string[] = [];
  for (const url of sub.lead) {
    const c = canonicalUrl(url);
    if (!c) continue;
    const direct = await itemId(c);
    const r = results.find((x) => x.url === url && x.id);
    const id = r?.id ?? direct;
    const exists = await env.DB.prepare("SELECT id FROM items WHERE id = ?1 AND status != 'rumor'").bind(id).first();
    if (exists && !leadIds.includes(id)) leadIds.push(id);
  }

  const scanned = new Map(sub.scans.map((s) => [s.category, s]));
  const failedCount = sub.scans.filter((s) => s.state === 'failed').length;
  const status = failedCount === 0 && scanned.size >= CATEGORIES.length ? 'complete' : failedCount >= CATEGORIES.length ? 'failed' : 'partial';

  if (status === 'failed' && sub.items.length === 0) {
    // Record the failed run but leave any existing edition untouched.
    await env.DB.prepare('UPDATE runs SET finished_at=?2, status=?3, error=?4, stats=?5 WHERE id=?1')
      .bind(runId, nowIso(), 'failed', 'all category scans failed', JSON.stringify({ items: 0 })).run();
    return { runId, status, edition: await loadEdition(env.DB, sub.editionDate), results };
  }

  const issue = await nextIssue(env.DB, sub.editionDate);
  const newCount = (await env.DB.prepare("SELECT COUNT(*) AS n FROM items WHERE edition_date = ?1 AND status NOT IN ('rumor', 'unverified') AND origin != 'fixture'")
    .bind(sub.editionDate).first<{ n: number }>())?.n ?? 0;
  await env.DB.prepare(`INSERT INTO editions (date, issue, published_at, model, origin, status, lead_ids, new_count, suggested, notes)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
      ON CONFLICT (date) DO UPDATE SET published_at=excluded.published_at, model=excluded.model, origin=excluded.origin,
        status=excluded.status, lead_ids=excluded.lead_ids, new_count=excluded.new_count, suggested=excluded.suggested, notes=excluded.notes`)
    .bind(sub.editionDate, issue, nowIso(), sub.model, origin, status, JSON.stringify(leadIds), newCount,
      JSON.stringify(sub.suggestedCategories), sub.notes)
    .run();

  const checkedAt = nowIso();
  for (const c of CATEGORIES) {
    const scan = scanned.get(c.id as never);
    const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM items WHERE edition_date = ?1 AND categories LIKE ?2')
      .bind(sub.editionDate, `%"${c.id}"%`).first<{ n: number }>())?.n ?? 0;
    await env.DB.prepare(`INSERT INTO category_scans (edition_date, category, state, note, failed_sources, item_count, checked_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        ON CONFLICT (edition_date, category) DO UPDATE SET state=excluded.state, note=excluded.note,
          failed_sources=excluded.failed_sources, item_count=excluded.item_count, checked_at=excluded.checked_at`)
      .bind(sub.editionDate, c.id, scan?.state ?? 'not-scanned', scan?.note ?? 'Not included in this run.',
        JSON.stringify(scan?.failedSources ?? []), count, checkedAt)
      .run();
  }

  const stats = {
    inserted: results.filter((r) => r.outcome === 'inserted').length,
    merged: results.filter((r) => r.outcome === 'merged').length,
    duplicates: results.filter((r) => r.outcome === 'duplicate').length,
    rejected: results.filter((r) => r.outcome === 'rejected').length,
  };
  await env.DB.prepare('UPDATE runs SET finished_at=?2, status=?3, stats=?4 WHERE id=?1')
    .bind(runId, nowIso(), status === 'complete' ? 'ok' : 'partial', JSON.stringify(stats)).run();

  // No silent model substitution: an edition produced by any other model is flagged in the inbox.
  const expected = env.ROUTINE_MODEL ?? 'claude-sonnet-5-5';
  if (origin === 'research' && !sub.model.toLowerCase().startsWith(expected.toLowerCase())) {
    await addNotification(env.DB, 'system', 'Edition produced by a different model',
      `The ${sub.editionDate} edition reports model "${sub.model}", not ${expected}. Check the daily task's model setting.`, '/#/settings');
  }
  if (origin === 'research' && sub.editionDate === today) {
    const pushedKey = `pushed:${sub.editionDate}`;
    const already = await getSetting<boolean>(env.DB, pushedKey, false);
    await addNotification(env.DB, 'edition', `Issue ${issue} is out`, `${newCount} discoveries across ${CATEGORIES.length} categories.`, '/#/today');
    if (!already) {
      await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?1, 'true') ON CONFLICT (key) DO NOTHING").bind(pushedKey).run();
      await sendPushToAll(env, { title: `RELAY No. ${String(issue).padStart(3, "0")}`, body: `${newCount} new discoveries are ready.`, url: '/#/today', tag: `edition-${sub.editionDate}` });
    }
    await notifyWatchlist(env, sub.editionDate);
  }
  return { runId, status, edition: await loadEdition(env.DB, sub.editionDate), results, stats };
}

async function notifyWatchlist(env: Env, date: string): Promise<void> {
  const words = await getSetting<string[]>(env.DB, 'watchlist', []);
  if (!words.length) return;
  const rows = await env.DB.prepare('SELECT title FROM items WHERE edition_date = ?1').bind(date).all<{ title: string }>();
  const hits = words.filter((w) => rows.results.some((r) => r.title.toLowerCase().includes(w)));
  if (hits.length) await addNotification(env.DB, 'watchlist', 'Watchlist matches', `Today mentions: ${hits.slice(0, 6).join(', ')}.`, `/#/search?q=${encodeURIComponent(hits[0]!)}`);
}

/** Context for the research task: what to cover and what it already has. */
export async function researchContext(env: Env) {
  const today = istDate();
  const days: string[] = [];
  for (let i = 1; i <= 7; i++) days.push(istDate(Date.now() - i * 86400_000));
  const have = await env.DB.prepare("SELECT date FROM editions WHERE origin = 'research' AND date >= ?1").bind(days[days.length - 1]).all<{ date: string }>();
  const haveSet = new Set(have.results.map((r) => r.date));
  const lastResearch = await env.DB.prepare("SELECT date, published_at FROM editions WHERE origin = 'research' ORDER BY date DESC LIMIT 1").first<{ date: string; published_at: string }>();
  const recent = await env.DB.prepare('SELECT canonical_url, title FROM items WHERE first_seen_at >= ?1 ORDER BY first_seen_at DESC LIMIT 600')
    .bind(new Date(Date.now() - 14 * 86400_000).toISOString()).all<{ canonical_url: string; title: string }>();
  const sources = await env.DB.prepare('SELECT id, name, homepage, feed_url, fetch, categories, kind, reliability, enabled, last_ok_at, last_status FROM sources WHERE enabled = 1').all();
  return {
    today,
    timezone: 'Asia/Kolkata',
    missedDates: days.filter((d) => !haveSet.has(d)).reverse(),
    coverSince: lastResearch?.published_at ?? new Date(Date.now() - 2 * 86400_000).toISOString(),
    lastResearchEdition: lastResearch?.date ?? null,
    categories: CATEGORIES.map(({ id, num, name, scope }) => ({ id, num, name, scope })),
    sources: sources.results,
    knownUrls: recent.results.map((r) => r.canonical_url),
    knownTitles: recent.results.slice(0, 200).map((r) => r.title),
    watchlist: await getSetting<string[]>(env.DB, 'watchlist', []),
    profile: await getSetting<string>(env.DB, 'profile', ''),
  };
}
