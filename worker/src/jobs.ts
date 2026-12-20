// Personal questions (Workflow B). The Worker creates a job, fires the owner's
// API-triggered Claude Code task with an opaque job id + single-use nonce, and
// accepts exactly one scoped callback. A trigger acknowledgement only moves the
// job to "researching"; it is never shown as an answer.
import type { Env } from './env.ts';
import type { AnswerCallback, AskJob, CategoryId } from '../../shared/schema.ts';
import { categoryById } from '../../shared/categories.ts';
import { sha256Hex } from '../../shared/feeds.ts';
import { HttpError, nowIso, randomToken } from './http.ts';
import { ITEM_SELECT, addNotification, getSetting, mapItem, type ItemRow } from './db.ts';

const MAX_ACTIVE = 2;
const DEDUPE_MINUTES = 10;

interface JobRow {
  id: string; thread_id: string; question: string; article_id: string | null; category: string | null;
  status: string; mode: string; nonce_hash: string | null; session_url: string | null; answer: string | null;
  citations: string; uncertainty: string | null; model: string | null; error: string | null;
  created_at: string; updated_at: string; deadline_at: string; dedupe_key: string; context: string;
}

export function mapJob(r: JobRow): AskJob {
  return {
    id: r.id, threadId: r.thread_id, question: r.question, articleId: r.article_id,
    category: r.category as CategoryId | null,
    status: (r.status === 'dispatching' ? 'queued' : r.status) as AskJob['status'],
    createdAt: r.created_at, updatedAt: r.updated_at, deadlineAt: r.deadline_at,
    answer: r.answer, citations: JSON.parse(r.citations || '[]'), uncertainty: r.uncertainty,
    model: r.model, error: r.error, sessionUrl: r.session_url, mode: r.mode as AskJob['mode'],
  };
}

const FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]+\/fire$/;
// Local integration tests only: a mock fire endpoint on loopback. Never set in production.
const LOCAL_FIRE_URL = /^http:\/\/127\.0\.0\.1:\d+\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]+\/fire$/;
export const routineConfigured = (env: Env) =>
  !!(env.ROUTINE_FIRE_URL && env.ROUTINE_FIRE_TOKEN && env.ANSWER_TOKEN &&
    (FIRE_URL.test(env.ROUTINE_FIRE_URL) || (env.ALLOW_LOCAL_ROUTINE === 'true' && LOCAL_FIRE_URL.test(env.ROUTINE_FIRE_URL))));

/** Mark overdue jobs as timed out. Called on reads and from cron. */
export async function sweepTimeouts(db: D1Database): Promise<number> {
  const r = await db.prepare(`UPDATE jobs SET status='timeout', nonce_hash=NULL, updated_at=?1,
      error=COALESCE(error, 'No answer arrived before the deadline.')
    WHERE status IN ('queued','dispatching','researching') AND deadline_at < ?1`).bind(nowIso()).run();
  return r.meta.changes ?? 0;
}

async function buildContext(env: Env, articleId: string | null, category: string | null, threadId: string) {
  const article = articleId
    ? await env.DB.prepare(`${ITEM_SELECT} WHERE i.id = ?1`).bind(articleId).first<ItemRow>()
    : null;
  const saved = await env.DB.prepare(`${ITEM_SELECT} WHERE s.saved_at IS NOT NULL ORDER BY s.saved_at DESC LIMIT 10`).all<ItemRow>();
  const lead = await env.DB.prepare("SELECT lead_ids, date FROM editions WHERE status != 'failed' ORDER BY date DESC LIMIT 1").first<{ lead_ids: string; date: string }>();
  const history = await env.DB.prepare("SELECT question, answer FROM jobs WHERE thread_id = ?1 AND status = 'answered' ORDER BY created_at DESC LIMIT 4")
    .bind(threadId).all<{ question: string; answer: string }>();
  const a = article ? mapItem(article) : null;
  return {
    article: a && { id: a.id, title: a.title, url: a.canonicalUrl, published: a.publishedAt, status: a.status,
      whatChanged: a.whatChanged, hardware: a.hardware, sources: a.sources.map((s) => s.url) },
    category: category ? categoryById(category)?.name ?? null : null,
    saved: saved.results.map((r) => ({ title: r.title, url: r.canonical_url })),
    latestEdition: lead?.date ?? null,
    leadIds: lead ? JSON.parse(lead.lead_ids) : [],
    previousTurns: history.results.reverse().map((h) => ({ q: h.question, a: (h.answer ?? '').slice(0, 1500) })),
    profile: await getSetting<string>(env.DB, 'profile', ''),
  };
}

export async function createJob(env: Env, input: { question: string; articleId: string | null; category: string | null; threadId: string | null }, fetchImpl: typeof fetch = fetch): Promise<AskJob> {
  await sweepTimeouts(env.DB);
  const dedupeKey = await sha256Hex(`${input.question.trim().toLowerCase().replace(/\s+/g, ' ')}|${input.articleId ?? ''}|${input.category ?? ''}`);
  const recent = await env.DB.prepare(`SELECT * FROM jobs WHERE dedupe_key = ?1 AND created_at >= ?2
      AND status IN ('queued','dispatching','researching','answered') ORDER BY created_at DESC LIMIT 1`)
    .bind(dedupeKey, new Date(Date.now() - DEDUPE_MINUTES * 60_000).toISOString()).first<JobRow>();
  if (recent) return mapJob(recent);

  const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued','dispatching','researching')").first<{ n: number }>();
  if ((active?.n ?? 0) >= MAX_ACTIVE) throw new HttpError(429, 'too_many_active', `${MAX_ACTIVE} questions are already being researched. Wait for one to finish.`);

  const id = (await sha256Hex(crypto.randomUUID())).slice(0, 32);
  const threadId = input.threadId ?? id;
  const now = new Date();
  const timeoutMin = Math.min(60, Math.max(5, Number(env.ASK_TIMEOUT_MINUTES ?? '30')));
  const deadline = new Date(now.getTime() + timeoutMin * 60_000).toISOString();
  const context = await buildContext(env, input.articleId, input.category, threadId);
  const mode = routineConfigured(env) ? 'routine' : 'unconfigured';
  const nonce = randomToken(32);

  await env.DB.prepare(`INSERT INTO jobs (id, thread_id, question, article_id, category, context, dedupe_key, status, mode,
      nonce_hash, created_at, updated_at, deadline_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?11,?12)`)
    .bind(id, threadId, input.question, input.articleId, input.category, JSON.stringify(context), dedupeKey,
      mode === 'routine' ? 'queued' : 'failed', mode, mode === 'routine' ? await sha256Hex(nonce) : null, now.toISOString(), deadline)
    .run();

  if (mode === 'unconfigured') {
    await env.DB.prepare('UPDATE jobs SET error=?2 WHERE id=?1')
      .bind(id, 'The Claude question task is not connected yet. Copy the question with sources, or open Claude.').run();
    return getJob(env, id);
  }
  await dispatch(env, id, nonce, input.question, context, fetchImpl);
  return getJob(env, id);
}

/** Fire the routine once. Retries only when the API says no session was created (429/503). */
async function dispatch(env: Env, id: string, nonce: string, question: string, context: unknown, fetchImpl: typeof fetch): Promise<void> {
  const claimed = await env.DB.prepare("UPDATE jobs SET status='dispatching', updated_at=?2 WHERE id=?1 AND status='queued'").bind(id, nowIso()).run();
  if (!claimed.meta.changes) return;
  const text = JSON.stringify({
    relay_job: { id, nonce, callback: `${env.PUBLIC_ORIGIN.replace(/\/$/, '')}/api/ask/${id}/answer` },
    question,
    context,
  });
  let lastError = 'unknown error';
  for (let attempt = 1; attempt <= 2; attempt++) {
    let res: Response;
    try {
      res = await fetchImpl(env.ROUTINE_FIRE_URL!, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.ROUTINE_FIRE_TOKEN}`,
          'anthropic-version': '2023-06-01',
          'anthropic-beta': 'experimental-cc-routine-2026-04-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      // Outcome unknown: a session may exist. Do not retry (no idempotency key).
      await fail(env, id, `Could not confirm the task started (${err instanceof Error ? err.message : 'network error'}). Check claude.ai/code before asking again.`);
      return;
    }
    if (res.ok) {
      const body = await res.json().catch(() => ({})) as { type?: string; claude_code_session_url?: string };
      const url = typeof body.claude_code_session_url === 'string' && body.claude_code_session_url.startsWith('https://claude.ai/') ? body.claude_code_session_url : null;
      await env.DB.prepare("UPDATE jobs SET status='researching', session_url=?2, updated_at=?3 WHERE id=?1 AND status='dispatching'")
        .bind(id, url, nowIso()).run();
      return;
    }
    const errBody = await res.json().catch(() => ({})) as { error?: { message?: string } };
    lastError = `Task trigger refused: HTTP ${res.status}${errBody.error?.message ? ` – ${errBody.error.message.slice(0, 200)}` : ''}`;
    if ((res.status === 429 || res.status === 503) && attempt === 1) {
      const wait = Math.min(5, Number(res.headers.get('retry-after') ?? '2'));
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    break;
  }
  await fail(env, id, lastError);
}

async function fail(env: Env, id: string, error: string) {
  await env.DB.prepare("UPDATE jobs SET status='failed', nonce_hash=NULL, error=?2, updated_at=?3 WHERE id=?1").bind(id, error, nowIso()).run();
}

export async function getJob(env: Env, id: string): Promise<AskJob> {
  await sweepTimeouts(env.DB);
  const row = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?1').bind(id).first<JobRow>();
  if (!row) throw new HttpError(404, 'not_found');
  return mapJob(row);
}

export async function listJobs(env: Env, threadId?: string): Promise<AskJob[]> {
  await sweepTimeouts(env.DB);
  const rows = threadId
    ? await env.DB.prepare('SELECT * FROM jobs WHERE thread_id = ?1 ORDER BY created_at ASC LIMIT 50').bind(threadId).all<JobRow>()
    : await env.DB.prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT 60').all<JobRow>();
  return rows.results.map(mapJob);
}

/** Answer callback: matching job, researching state, within deadline, single-use nonce. */
export async function acceptAnswer(env: Env, id: string, cb: AnswerCallback): Promise<AskJob> {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new HttpError(404, 'not_found');
  const row = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?1').bind(id).first<JobRow>();
  if (!row) throw new HttpError(404, 'not_found');
  if (row.status !== 'researching' || !row.nonce_hash) throw new HttpError(409, 'not_accepting', `Job is ${row.status}.`);
  if (Date.now() > Date.parse(row.deadline_at) + 2 * 60_000) {
    await env.DB.prepare("UPDATE jobs SET status='timeout', nonce_hash=NULL, updated_at=?2 WHERE id=?1").bind(id, nowIso()).run();
    throw new HttpError(410, 'expired', 'The answer window for this job has closed.');
  }
  if ((await sha256Hex(cb.nonce)) !== row.nonce_hash) throw new HttpError(403, 'bad_nonce');
  const upd = await env.DB.prepare(`UPDATE jobs SET status=?2, answer=?3, citations=?4, uncertainty=?5, model=?6, error=?7,
      nonce_hash=NULL, updated_at=?8 WHERE id=?1 AND status='researching' AND nonce_hash IS NOT NULL`)
    .bind(id, cb.status, cb.status === 'answered' ? cb.answer : null, JSON.stringify(cb.citations), cb.uncertainty || null,
      cb.model, cb.status === 'failed' ? (cb.error || 'The task reported a failure.') : null, nowIso())
    .run();
  if (!upd.meta.changes) throw new HttpError(409, 'not_accepting');
  if (cb.status === 'answered') await addNotification(env.DB, 'answer', 'Answer ready', row.question.slice(0, 140), `/#/ask/${row.thread_id}`);
  return getJob(env, id);
}
