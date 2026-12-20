import { HttpError } from './http.ts';

/** Fixed-window counter in D1. Throws 429 with Retry-After when exceeded. */
export async function rateLimit(db: D1Database, bucket: string, limit: number, windowSec: number): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - (now % windowSec);
  const row = await db
    .prepare(`INSERT INTO rate_limits (bucket, window_start, count) VALUES (?1, ?2, 1)
              ON CONFLICT (bucket, window_start) DO UPDATE SET count = count + 1
              RETURNING count`)
    .bind(bucket, windowStart)
    .first<{ count: number }>();
  if ((row?.count ?? 0) > limit) {
    const retry = windowStart + windowSec - now;
    throw new HttpError(429, 'rate_limited', `Too many requests. Try again in ${retry}s.`, { 'retry-after': String(retry) });
  }
  // Opportunistic cleanup of stale windows.
  if (Math.random() < 0.05) await db.prepare('DELETE FROM rate_limits WHERE window_start < ?1').bind(now - 86400 * 2).run();
}

export function clientIp(req: Request): string {
  return req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip') ?? 'local';
}
