export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Public origin of this deployment, e.g. https://relay.example.workers.dev */
  PUBLIC_ORIGIN: string;
  /** "pbkdf2:<iterations>:<saltB64url>:<hashB64url>" (legacy "$" separators accepted) — generated on /setup.html */
  OWNER_PASSPHRASE_HASH?: string;
  SESSION_DAYS?: string;
  /** Bearer token for POST /api/ingest/* (daily research task only). */
  INGEST_TOKEN?: string;
  /** Bearer token for answer callbacks (question task only). */
  ANSWER_TOKEN?: string;
  /** https://api.anthropic.com/v1/claude_code/routines/trig_.../fire */
  ROUTINE_FIRE_URL?: string;
  /** Per-routine API trigger token (sk-ant-oat01-...). Server-only. */
  ROUTINE_FIRE_TOKEN?: string;
  ROUTINE_MODEL?: string;
  ASK_TIMEOUT_MINUTES?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  /** Streaming Messages API: stays off until the owner authorises API spend. */
  ANTHROPIC_API_ENABLED?: string;
  ANTHROPIC_API_KEY?: string;
  FEED_BATCH_SIZE?: string;
  /** "false" disables the built-in registry in the collector (tests). */
  COLLECT_BUILTIN_SOURCES?: string;
  /** Local development only: allow http:// custom feeds on localhost. */
  ALLOW_LOCAL_FEEDS?: string;
  /** Local integration tests only: accept a loopback mock for ROUTINE_FIRE_URL. */
  ALLOW_LOCAL_ROUTINE?: string;
}
