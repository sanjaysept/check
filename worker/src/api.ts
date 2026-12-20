import type { Env } from './env.ts';
import {
  AnswerCallback, AskRequest, EditionSubmission, FollowPatch, ItemQuery, ItemStatePatch, LoginRequest,
  PushSubscription, ProfilePut, SourceCreate, SourcePatch, WatchlistPut, type CategorySummary, type Edition,
} from '../../shared/schema.ts';
import { CATEGORIES } from '../../shared/categories.ts';
import { istDate, sha256Hex } from '../../shared/feeds.ts';
import { HttpError, bearer, json, nowIso, parseQuery, readJson } from './http.ts';
import { clientIp, rateLimit } from './ratelimit.ts';
import { createSession, destroySession, isOwner, requireOwner, requireToken, verifyPassphrase } from './auth.ts';
import { ITEM_SELECT, getSetting, loadEdition, mapItem, putSetting, type ItemRow } from './db.ts';
import { ingestEdition, researchContext } from './ingest.ts';
import { acceptAnswer, createJob, getJob, listJobs, routineConfigured } from './jobs.ts';
import { allowedPushEndpoint, pushConfigured, sendPushToAll } from './push.ts';
import { collectBatch, syncRegistry } from './collector.ts';
import { streamAnswer } from './stream.ts';

type Handler = (req: Request, env: Env, params: Record<string, string>, url: URL) => Promise<Response>;
const routes: { method: string; pattern: RegExp; keys: string[]; handler: Handler }[] = [];
function route(method: string, path: string, handler: Handler) {
  const keys: string[] = [];
  const pattern = new RegExp('^' + path.replace(/:(\w+)/g, (_, k: string) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, pattern, keys, handler });
}

export async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = url.pathname.match(r.pattern);
    if (!m) continue;
    const params: Record<string, string> = {};
    r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]!); });
    return r.handler(req, env, params, url);
  }
  throw new HttpError(404, 'not_found', 'No such endpoint.');
}

const owner = (h: Handler): Handler => async (req, env, p, url) => { await requireOwner(env, req); return h(req, env, p, url); };

/* ---------------- auth ---------------- */

route('POST', '/api/auth/login', async (req, env) => {
  await rateLimit(env.DB, `login:${clientIp(req)}`, 5, 900);
  await rateLimit(env.DB, 'login:all', 30, 86400);
  const { passphrase } = await readJson(req, LoginRequest, 2000);
  if (!(await verifyPassphrase(env, passphrase))) throw new HttpError(401, 'invalid_credentials', 'That passphrase is not correct.');
  return json({ ok: true }, 200, { 'set-cookie': await createSession(env, req) });
});

route('POST', '/api/auth/logout', async (req, env) => json({ ok: true }, 200, { 'set-cookie': await destroySession(env, req) }));

route('GET', '/api/auth/me', async (req, env) => json({ owner: await isOwner(env, req), configured: !!env.OWNER_PASSPHRASE_HASH }));

/* ---------------- editions ---------------- */

async function latestEdition(env: Env): Promise<{ edition: Edition | null; today: Edition | null }> {
  const latest = await env.DB.prepare("SELECT date FROM editions WHERE status != 'failed' ORDER BY date DESC LIMIT 1").first<{ date: string }>();
  const today = await loadEdition(env.DB, istDate());
  return { edition: latest ? await loadEdition(env.DB, latest.date) : null, today };
}

route('GET', '/api/edition/latest', owner(async (_req, env) => {
  const { edition, today } = await latestEdition(env);
  const leads = edition?.leadIds.length
    ? (await env.DB.prepare(`${ITEM_SELECT} WHERE i.id IN (${edition.leadIds.map(() => '?').join(',')})`).bind(...edition.leadIds).all<ItemRow>()).results.map(mapItem)
    : [];
  leads.sort((a, b) => edition!.leadIds.indexOf(a.id) - edition!.leadIds.indexOf(b.id));
  const lastRun = await env.DB.prepare("SELECT kind, finished_at, status FROM runs WHERE status IN ('ok','partial') ORDER BY finished_at DESC LIMIT 1").first();
  return json({ edition, leads, todayStatus: today?.status ?? 'pending', lastSuccessfulRun: lastRun ?? null, serverTime: nowIso() });
}));

route('GET', '/api/editions', owner(async (_req, env) => {
  const rows = await env.DB.prepare('SELECT date, issue, status, origin, new_count, model, published_at FROM editions ORDER BY date DESC LIMIT 120').all();
  return json({ editions: rows.results });
}));

route('GET', '/api/edition/:date', owner(async (_req, env, p) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date!)) throw new HttpError(422, 'validation_failed');
  const edition = await loadEdition(env.DB, p.date!);
  if (!edition) throw new HttpError(404, 'not_found', 'No edition for that date.');
  const items = await env.DB.prepare(`${ITEM_SELECT} WHERE i.edition_date = ?1 ORDER BY i.significance DESC LIMIT 200`).bind(p.date).all<ItemRow>();
  return json({ edition, items: items.results.map(mapItem) });
}));

/* ---------------- items ---------------- */

route('GET', '/api/items', owner(async (_req, env, _p, url) => {
  const q = parseQuery(url, ItemQuery);
  const where: string[] = [];
  const args: unknown[] = [];
  let from = ITEM_SELECT;
  if (q.q) {
    const terms = q.q.replace(/["*^():]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 8).map((t) => `"${t}"*`).join(' ');
    if (terms) {
      from = `SELECT i.*, s.read_at, s.saved_at, s.read_later_at FROM items_fts f
        JOIN items_fts_map m ON m.rowid = f.rowid JOIN items i ON i.id = m.item_id
        LEFT JOIN item_state s ON s.item_id = i.id`;
      where.push('items_fts MATCH ?');
      args.push(terms);
    }
  }
  if (q.category) { where.push('i.categories LIKE ?'); args.push(`%"${q.category}"%`); }
  if (q.free) where.push("i.pricing IN ('free','open-source')");
  if (q.oss) where.push("i.pricing = 'open-source'");
  if (q.local) where.push('i.runs_locally = 1');
  if (q.fits) where.push("i.fits_gpu IN ('yes','tight')");
  if (q.unread) where.push('s.read_at IS NULL');
  if (q.saved) where.push('s.saved_at IS NOT NULL');
  if (q.later) where.push('s.read_later_at IS NOT NULL');
  if (q.since) { where.push('i.first_seen_at > ?'); args.push(q.since); }
  if (q.edition) { where.push('i.edition_date = ?'); args.push(q.edition); }
  if (q.origin) { where.push('i.origin = ?'); args.push(q.origin); }
  const sql = `${from} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${q.q ? 'f.rank,' : ''} COALESCE(i.published_at, i.first_seen_at) DESC LIMIT ? OFFSET ?`;
  const rows = await env.DB.prepare(sql).bind(...args, q.limit, q.offset).all<ItemRow>();
  return json({ items: rows.results.map(mapItem) });
}));

route('GET', '/api/items/:id', owner(async (_req, env, p) => {
  const row = await env.DB.prepare(`${ITEM_SELECT} WHERE i.id = ?1`).bind(p.id).first<ItemRow>();
  if (!row) throw new HttpError(404, 'not_found');
  return json({ item: mapItem(row) });
}));

route('POST', '/api/items/:id/state', owner(async (req, env, p) => {
  const patch = await readJson(req, ItemStatePatch, 500);
  const exists = await env.DB.prepare('SELECT id FROM items WHERE id = ?1').bind(p.id).first();
  if (!exists) throw new HttpError(404, 'not_found');
  const now = nowIso();
  const val = (v: boolean | undefined) => (v === undefined ? undefined : v ? now : null);
  await env.DB.prepare(`INSERT INTO item_state (item_id, read_at, saved_at, read_later_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
      ON CONFLICT (item_id) DO UPDATE SET
        read_at = CASE WHEN ?6 THEN excluded.read_at ELSE item_state.read_at END,
        saved_at = CASE WHEN ?7 THEN excluded.saved_at ELSE item_state.saved_at END,
        read_later_at = CASE WHEN ?8 THEN excluded.read_later_at ELSE item_state.read_later_at END,
        updated_at = excluded.updated_at`)
    .bind(p.id, val(patch.read) ?? null, val(patch.saved) ?? null, val(patch.readLater) ?? null, now,
      patch.read !== undefined ? 1 : 0, patch.saved !== undefined ? 1 : 0, patch.readLater !== undefined ? 1 : 0)
    .run();
  const row = await env.DB.prepare(`${ITEM_SELECT} WHERE i.id = ?1`).bind(p.id).first<ItemRow>();
  return json({ item: mapItem(row!) });
}));

/* ---------------- categories ---------------- */

route('GET', '/api/categories', owner(async (_req, env) => {
  const { edition } = await latestEdition(env);
  const prefs = await env.DB.prepare('SELECT * FROM category_prefs').all<{ category: string; followed: number; favorite: number }>();
  const counts = await env.DB.prepare(`SELECT j.value AS cat, COUNT(*) AS total, SUM(CASE WHEN s.read_at IS NULL THEN 1 ELSE 0 END) AS unread
      FROM items i, json_each(i.categories) j LEFT JOIN item_state s ON s.item_id = i.id
      WHERE i.origin != 'fixture' GROUP BY j.value`).all<{ cat: string; total: number; unread: number }>();
  const out: CategorySummary[] = CATEGORIES.map((c) => {
    const pref = prefs.results.find((p) => p.category === c.id);
    const cnt = counts.results.find((x) => x.cat === c.id);
    const scan = edition?.scans.find((s) => s.id === c.id);
    return {
      id: c.id as CategorySummary['id'],
      unread: cnt?.unread ?? 0,
      total: cnt?.total ?? 0,
      followed: pref ? !!pref.followed : true,
      favorite: pref ? !!pref.favorite : false,
      status: scan ?? { id: c.id as CategorySummary['id'], state: 'not-scanned', note: 'No scan recorded yet.', checkedAt: null, itemCount: 0, failedSources: [] },
    };
  });
  return json({ categories: out, edition: edition?.date ?? null, suggested: edition?.suggestedCategories ?? [] });
}));

route('POST', '/api/categories/:id/prefs', owner(async (req, env, p) => {
  if (!CATEGORIES.some((c) => c.id === p.id)) throw new HttpError(404, 'not_found');
  const patch = await readJson(req, FollowPatch, 200);
  await env.DB.prepare(`INSERT INTO category_prefs (category, followed, favorite) VALUES (?1, COALESCE(?2, 1), COALESCE(?3, 0))
      ON CONFLICT (category) DO UPDATE SET followed = COALESCE(?2, followed), favorite = COALESCE(?3, favorite)`)
    .bind(p.id, patch.followed === undefined ? null : patch.followed ? 1 : 0, patch.favorite === undefined ? null : patch.favorite ? 1 : 0).run();
  return json({ ok: true });
}));

route('GET', '/api/categories/:id/archive', owner(async (_req, env, p) => {
  if (!CATEGORIES.some((c) => c.id === p.id)) throw new HttpError(404, 'not_found');
  const rows = await env.DB.prepare(`SELECT e.date, e.issue, c.state, c.note, c.item_count, c.failed_sources FROM category_scans c
      JOIN editions e ON e.date = c.edition_date WHERE c.category = ?1 ORDER BY e.date DESC LIMIT 60`).bind(p.id).all();
  return json({ archive: rows.results });
}));

/* ---------------- personal ---------------- */

route('GET', '/api/watchlist', owner(async (_req, env) => json({ keywords: await getSetting<string[]>(env.DB, 'watchlist', []) })));
route('PUT', '/api/watchlist', owner(async (req, env) => {
  const { keywords } = await readJson(req, WatchlistPut, 4000);
  await putSetting(env.DB, 'watchlist', [...new Set(keywords)]);
  return json({ keywords: [...new Set(keywords)] });
}));

route('GET', '/api/profile', owner(async (_req, env) => json({ profile: await getSetting<string>(env.DB, 'profile', '') })));
route('PUT', '/api/profile', owner(async (req, env) => {
  const { profile } = await readJson(req, ProfilePut, 4000);
  await putSetting(env.DB, 'profile', profile);
  return json({ profile });
}));

route('POST', '/api/visit', owner(async (_req, env) => {
  const previous = await getSetting<string | null>(env.DB, 'last_visit_at', null);
  await putSetting(env.DB, 'last_visit_at', nowIso());
  return json({ previous });
}));

route('GET', '/api/since', owner(async (_req, env, _p, url) => {
  const since = url.searchParams.get('since') ?? (await getSetting<string | null>(env.DB, 'last_visit_at', null)) ?? new Date(Date.now() - 86400_000).toISOString();
  const rows = await env.DB.prepare(`${ITEM_SELECT} WHERE i.first_seen_at > ?1 AND i.origin != 'fixture' ORDER BY i.significance DESC LIMIT 60`).bind(since).all<ItemRow>();
  return json({ since, items: rows.results.map(mapItem) });
}));

route('GET', '/api/recap', owner(async (_req, env) => {
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const rows = await env.DB.prepare(`${ITEM_SELECT} WHERE i.first_seen_at > ?1 AND i.origin != 'fixture' AND i.status != 'rumor'
      ORDER BY i.significance DESC LIMIT 40`).bind(since).all<ItemRow>();
  const editions = await env.DB.prepare('SELECT date, issue, status, new_count FROM editions WHERE date >= ?1 ORDER BY date DESC').bind(istDate(Date.now() - 7 * 86400_000)).all();
  return json({ since, items: rows.results.map(mapItem), editions: editions.results });
}));

/* ---------------- sources ---------------- */

route('GET', '/api/sources', owner(async (_req, env) => {
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM sources').first<{ n: number }>();
  if (!n?.n) await syncRegistry(env);
  const rows = await env.DB.prepare(`SELECT id, name, homepage, feed_url, fetch, categories, kind, reliability, enabled, custom,
      last_checked_at, last_ok_at, last_status, last_error, fail_count FROM sources ORDER BY fetch = 'routine', name`).all();
  return json({ sources: rows.results.map((r: Record<string, unknown>) => ({ ...r, categories: JSON.parse(String(r.categories)) })) });
}));

route('POST', '/api/sources', owner(async (req, env) => {
  const s = await readJson(req, SourceCreate, 4000);
  const local = env.ALLOW_LOCAL_FEEDS === 'true' && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(s.feedUrl);
  if (!s.feedUrl.startsWith('https://') && !local) throw new HttpError(422, 'validation_failed', 'Feeds must use https.');
  const id = `custom-${(await sha256Hex(s.feedUrl)).slice(0, 10)}`;
  await env.DB.prepare(`INSERT INTO sources (id, name, homepage, feed_url, fetch, categories, kind, reliability, custom)
      VALUES (?1, ?2, ?3, ?4, 'rss', ?5, ?6, ?7, 1) ON CONFLICT (id) DO NOTHING`)
    .bind(id, s.name, s.homepage, s.feedUrl, JSON.stringify(s.categories), s.kind, s.reliability).run();
  return json({ id }, 201);
}));

route('PATCH', '/api/sources/:id', owner(async (req, env, p) => {
  const { enabled } = await readJson(req, SourcePatch, 200);
  const r = await env.DB.prepare('UPDATE sources SET enabled = ?2 WHERE id = ?1').bind(p.id, enabled ? 1 : 0).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found');
  return json({ ok: true });
}));

route('POST', '/api/collect', owner(async (req, env) => {
  await rateLimit(env.DB, 'collect', 6, 3600);
  await syncRegistry(env);
  return json(await collectBatch(env, { force: new URL(req.url).searchParams.get('force') === '1' }));
}));

/* ---------------- notifications + push ---------------- */

route('GET', '/api/notifications', owner(async (_req, env) => {
  const rows = await env.DB.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50').all();
  return json({ notifications: rows.results });
}));
route('POST', '/api/notifications/read', owner(async (_req, env) => {
  await env.DB.prepare('UPDATE notifications SET read_at = ?1 WHERE read_at IS NULL').bind(nowIso()).run();
  return json({ ok: true });
}));

route('GET', '/api/push/key', owner(async (_req, env) => json({ key: pushConfigured(env) ? env.VAPID_PUBLIC_KEY : null })));
route('POST', '/api/push/subscribe', owner(async (req, env) => {
  const sub = await readJson(req, PushSubscription, 4000);
  if (!allowedPushEndpoint(sub.endpoint)) throw new HttpError(422, 'validation_failed', 'Unsupported push service.');
  await env.DB.prepare(`INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`)
    .bind(sub.endpoint, sub.keys.p256dh, sub.keys.auth, nowIso()).run();
  return json({ ok: true }, 201);
}));
route('POST', '/api/push/unsubscribe', owner(async (req, env) => {
  const { endpoint } = await readJson(req, PushSubscription.pick({ endpoint: true }), 3000);
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).run();
  return json({ ok: true });
}));
route('POST', '/api/push/test', owner(async (_req, env) => {
  await rateLimit(env.DB, 'push-test', 5, 3600);
  if (!pushConfigured(env)) throw new HttpError(503, 'not_configured', 'Push keys are not configured on the server.');
  const r = await sendPushToAll(env, { title: 'RELAY test', body: 'Notifications are working on this device.', url: '/#/settings', tag: 'test' });
  return json(r);
}));

/* ---------------- assistant ---------------- */

route('POST', '/api/ask', owner(async (req, env) => {
  await rateLimit(env.DB, 'ask', 12, 3600);
  const body = await readJson(req, AskRequest, 8000);
  return json({ job: await createJob(env, body) }, 201);
}));
route('GET', '/api/ask', owner(async (_req, env, _p, url) => {
  const thread = url.searchParams.get('thread') ?? undefined;
  if (thread && !/^[a-f0-9]{32}$/.test(thread)) throw new HttpError(422, 'validation_failed');
  return json({ jobs: await listJobs(env, thread) });
}));
route('GET', '/api/ask/:id', owner(async (_req, env, p) => json({ job: await getJob(env, p.id!) })));
route('POST', '/api/ask/stream', owner(async (req, env) => streamAnswer(req, env)));

/** Callback from the question task. Separate token; job-scoped nonce. */
route('POST', '/api/ask/:id/answer', async (req, env, p) => {
  requireToken(bearer(req), env.ANSWER_TOKEN, 'ANSWER_TOKEN');
  await rateLimit(env.DB, 'answer', 60, 3600);
  const cb = await readJson(req, AnswerCallback, 64_000);
  return json({ job: await acceptAnswer(env, p.id!, cb) });
});

/* ---------------- research task (machine) ---------------- */

route('GET', '/api/ingest/context', async (req, env) => {
  requireToken(bearer(req), env.INGEST_TOKEN, 'INGEST_TOKEN');
  await rateLimit(env.DB, 'ingest-context', 30, 3600);
  await syncRegistry(env);
  return json(await researchContext(env));
});

route('POST', '/api/ingest/edition', async (req, env) => {
  requireToken(bearer(req), env.INGEST_TOKEN, 'INGEST_TOKEN');
  // Missed-day recovery can post one edition per missed date (up to 8) plus retries.
  await rateLimit(env.DB, 'ingest', 20, 3600);
  const sub = await readJson(req, EditionSubmission, 900_000);
  const result = await ingestEdition(env, sub, sub.kind === 'seed' ? 'seed' : 'research');
  return json({ ok: true, runId: result.runId, status: result.status, stats: result.stats ?? null,
    rejected: result.results.filter((r) => r.outcome === 'rejected').map((r) => ({ url: r.url, reason: r.reason })) });
});

/* ---------------- settings status ---------------- */

route('GET', '/api/status', owner(async (_req, env) => {
  const lastRoutine = await env.DB.prepare("SELECT * FROM runs WHERE kind = 'routine' ORDER BY started_at DESC LIMIT 1").first();
  const lastFeed = await env.DB.prepare("SELECT * FROM runs WHERE kind = 'feed' ORDER BY started_at DESC LIMIT 1").first();
  const lastOk = await env.DB.prepare("SELECT kind, finished_at FROM runs WHERE status IN ('ok','partial') ORDER BY finished_at DESC LIMIT 1").first();
  const failed = await env.DB.prepare("SELECT id, name, last_error, last_checked_at, fail_count FROM sources WHERE last_status = 'error' AND enabled = 1 ORDER BY fail_count DESC").all();
  const counts = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM items) AS items, (SELECT COUNT(*) FROM editions) AS editions,
      (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM push_subscriptions) AS devices, (SELECT COUNT(*) FROM jobs) AS jobs`).first();
  const sizeProbe = await env.DB.prepare('SELECT 1').run();
  return json({
    ai: {
      questions: routineConfigured(env) ? 'routine' : 'not-connected',
      dailyResearch: env.INGEST_TOKEN ? 'token-configured' : 'not-connected',
      model: env.ROUTINE_MODEL ?? 'claude-sonnet-5-5',
      apiStreaming: env.ANTHROPIC_API_ENABLED === 'true' && env.ANTHROPIC_API_KEY ? 'enabled' : 'disabled',
    },
    schedule: { cron: '30 2 * * * (UTC)', local: '08:00 daily, Asia/Kolkata', collectorTicks: 'every 10 minutes' },
    lastRoutineRun: lastRoutine ?? null,
    lastFeedRun: lastFeed ?? null,
    lastSuccessfulRun: lastOk ?? null,
    failedSources: failed.results,
    push: { configured: pushConfigured(env), devices: (counts as Record<string, number> | null)?.devices ?? 0 },
    storage: { ...(counts ?? {}), dbBytes: (sizeProbe.meta as { size_after?: number }).size_after ?? null },
    serverTime: nowIso(),
  });
}));
