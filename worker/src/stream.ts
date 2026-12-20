// Optional streaming Messages API path for claude-sonnet-5-5.
// DISABLED by default: it stays off until the owner explicitly authorises API
// spending by setting ANTHROPIC_API_ENABLED="true" and the ANTHROPIC_API_KEY secret.
import type { Env } from './env.ts';
import { AskRequest } from '../../shared/schema.ts';
import { HttpError, readJson } from './http.ts';
import { rateLimit } from './ratelimit.ts';
import { ITEM_SELECT, getSetting, mapItem, type ItemRow } from './db.ts';

export const API_MODEL = 'claude-sonnet-5-5';

export async function streamAnswer(req: Request, env: Env): Promise<Response> {
  if (env.ANTHROPIC_API_ENABLED !== 'true' || !env.ANTHROPIC_API_KEY) {
    throw new HttpError(403, 'api_disabled', 'Direct API answers are disabled. They need explicit authorisation because they are billed per token.');
  }
  await rateLimit(env.DB, 'stream', 20, 3600);
  const body = await readJson(req, AskRequest, 8000);
  const article = body.articleId ? await env.DB.prepare(`${ITEM_SELECT} WHERE i.id = ?1`).bind(body.articleId).first<ItemRow>() : null;
  const profile = await getSetting<string>(env.DB, 'profile', '');
  const system = [
    'You are RELAY, a private technology research assistant. Answer only from the provided context and well-established facts.',
    'Say plainly when something is uncertain or not in the context. Never invent links, dates, benchmarks or hardware figures; label estimates as estimates.',
    profile && `Owner profile: ${profile}`,
  ].filter(Boolean).join('\n');
  const context = article ? `<article>${JSON.stringify(mapItem(article))}</article>` : '';
  const upstream = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: API_MODEL, max_tokens: 1500, stream: true, system,
      messages: [{ role: 'user', content: `${context}\n\n${body.question}` }],
    }),
  });
  if (!upstream.ok || !upstream.body) throw new HttpError(502, 'upstream_error', `Messages API returned ${upstream.status}.`);
  return new Response(upstream.body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
}
