import type { Env } from './env.ts';
import { errorResponse } from './http.ts';
import { handleApi } from './api.ts';
import { collectBatch, syncRegistry } from './collector.ts';
import { sweepTimeouts } from './jobs.ts';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(req, env, url);
      } catch (err) {
        return errorResponse(err);
      }
    }
    // Static app shell and assets.
    const res = await env.ASSETS.fetch(req);
    const headers = new Headers(res.headers);
    headers.set('content-security-policy', CSP);
    headers.set('x-content-type-options', 'nosniff');
    headers.set('referrer-policy', 'no-referrer');
    headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    if (url.pathname === '/sw.js' || url.pathname.endsWith('.html') || url.pathname === '/') headers.set('cache-control', 'no-cache');
    return new Response(res.body, { status: res.status, headers });
  },

  /** Cron: every 10 minutes. Sweeps timed-out questions; drains due feeds in bounded batches. */
  async scheduled(_ctrl: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      await sweepTimeouts(env.DB);
      await syncRegistry(env);
      await collectBatch(env);
    })());
  },
} satisfies ExportedHandler<Env>;
