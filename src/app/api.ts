// Client data layer. Three modes:
//   live     - talking to the RELAY Worker (owner signed in)
//   offline  - Worker unreachable; the service worker serves the last downloaded edition
//   preview  - no backend at all (static preview): read-only seed edition from /data/preview.json
//   hosted   - running as a claude.ai artifact: data in the artifact's database, Claude via the page
import { signal } from '@preact/signals';
import * as hosted from './hosted.ts';
import { useMemoryRouting } from './router.ts';
import type { AskJob, CategorySummary, Edition, Item } from '../../shared/schema.ts';
import { CATEGORIES } from '../../shared/categories.ts';

export type Mode = 'loading' | 'live' | 'offline' | 'preview' | 'hosted' | 'signed-out' | 'unconfigured';
export const mode = signal<Mode>('loading');
export const online = signal<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine);

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

async function raw<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.method && init.method !== 'GET') {
    headers.set('x-relay', '1');
    if (init.body) headers.set('content-type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const fromCache = res.headers.get('x-relay-cache') === 'offline';
  if (fromCache) online.value = false;
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const b = (body ?? {}) as { error?: string; message?: string };
    throw new ApiError(res.status, b.error ?? 'http_error', b.message ?? `Request failed (${res.status}).`);
  }
  return body as T;
}

/* ---------------- preview data (static, no backend) ---------------- */

interface PreviewData {
  generatedAt: string;
  edition: Edition;
  leads: Item[];
  items: Item[];
  lastSuccessfulRun: { kind: string; finished_at: string } | null;
  note: string;
}
let preview: PreviewData | null = null;
const LOCAL_STATE = 'relay:preview-state';
type LocalState = Record<string, { read?: boolean; saved?: boolean; readLater?: boolean }>;
const localState = (): LocalState => { try { return JSON.parse(localStorage.getItem(LOCAL_STATE) ?? '{}'); } catch { return {}; } };
const withLocal = (it: Item): Item => ({ ...it, ...(localState()[it.id] ?? {}) });

async function loadPreview(): Promise<PreviewData> {
  if (!preview) preview = await raw<PreviewData>('./data/preview.json');
  return preview;
}

/* ---------------- offline write queue (read/saved state sync) ---------------- */

const QUEUE = 'relay:queue';
type Patch = { id: string; patch: { read?: boolean; saved?: boolean; readLater?: boolean } };
const readQueue = (): Patch[] => { try { return JSON.parse(localStorage.getItem(QUEUE) ?? '[]'); } catch { return []; } };
export const pendingSync = signal<number>(typeof localStorage === 'undefined' ? 0 : readQueue().length);

export async function flushQueue(): Promise<void> {
  if (mode.value !== 'live') return;
  const q = readQueue();
  const left: Patch[] = [];
  for (const p of q) {
    try { await raw(`/api/items/${p.id}/state`, { method: 'POST', body: JSON.stringify(p.patch) }); }
    catch (e) { if (!(e instanceof ApiError) || e.status >= 500) left.push(p); }
  }
  localStorage.setItem(QUEUE, JSON.stringify(left));
  pendingSync.value = left.length;
  if (!left.length) localStorage.setItem('relay:last-sync', new Date().toISOString());
}

export const lastSync = signal<string | null>(typeof localStorage === 'undefined' ? null : localStorage.getItem('relay:last-sync'));

/* ---------------- public API ---------------- */

export async function boot(): Promise<Mode> {
  if (hosted.inHostFrame()) {
    useMemoryRouting();
    if (await hosted.initHosted().catch(() => false)) { mode.value = 'hosted'; return mode.value; }
    // No database in this view (signed out, or not granted): show the static preview.
    try { await loadPreview(); mode.value = 'preview'; } catch { mode.value = 'offline'; }
    return mode.value;
  }
  try {
    const me = await raw<{ owner: boolean; configured: boolean }>('/api/auth/me');
    mode.value = !me.configured ? 'unconfigured' : me.owner ? (online.value ? 'live' : 'offline') : 'signed-out';
  } catch (e) {
    // No backend reachable. If the app was installed and has a cached edition, the
    // service worker answers API calls; otherwise fall back to the static preview.
    try { await loadPreview(); mode.value = 'preview'; }
    catch { mode.value = 'offline'; }
  }
  if (mode.value === 'live') void flushQueue();
  return mode.value;
}

export async function login(passphrase: string): Promise<void> {
  await raw('/api/auth/login', { method: 'POST', body: JSON.stringify({ passphrase }) });
  mode.value = 'live';
}
export async function logout(): Promise<void> {
  await raw('/api/auth/logout', { method: 'POST' });
  mode.value = 'signed-out';
}

export interface Latest { edition: Edition | null; leads: Item[]; todayStatus: string; lastSuccessfulRun: { kind: string; finished_at: string } | null }

export async function getLatest(): Promise<Latest> {
  if (mode.value === 'hosted') {
    const doc = hosted.latestEdition();
    const st = hosted.itemState();
    const run = hosted.lastRun.value;
    const leads = doc ? doc.edition.leadIds.map((id) => doc.items.find((i) => i.id === id)).filter((i): i is Item => !!i).map((i) => ({ ...i, read: false, saved: false, readLater: false, ...(st[i.id] ?? {}) })) : [];
    return {
      edition: doc?.edition ?? null, leads, todayStatus: run?.status === 'running' ? 'running' : doc?.edition.status ?? 'none',
      lastSuccessfulRun: doc ? { kind: doc.edition.origin === 'research' ? 'routine' : 'seed', finished_at: doc.edition.publishedAt } : null,
    };
  }
  if (mode.value === 'preview') {
    const p = await loadPreview();
    return { edition: p.edition, leads: p.leads.map(withLocal), todayStatus: p.edition.status, lastSuccessfulRun: p.lastSuccessfulRun };
  }
  return raw<Latest>('/api/edition/latest');
}

export async function getCategories(): Promise<{ categories: CategorySummary[]; suggested: Edition['suggestedCategories'] }> {
  if (mode.value === 'hosted') {
    const doc = hosted.latestEdition();
    const all = hosted.allItems();
    const cp = hosted.getPrefs().categories;
    return {
      suggested: doc?.edition.suggestedCategories ?? [],
      categories: CATEGORIES.map((c) => {
        const its = all.filter((i) => i.categories.includes(c.id as Item['categories'][number]));
        const scan = doc?.edition.scans.find((s) => s.id === c.id);
        return {
          id: c.id as CategorySummary['id'], total: its.length, unread: its.filter((i) => !i.read).length,
          followed: cp[c.id]?.followed ?? true, favorite: cp[c.id]?.favorite ?? false,
          status: scan ?? { id: c.id as CategorySummary['id'], state: 'not-scanned', note: '', checkedAt: null, itemCount: 0, failedSources: [] },
        };
      }),
    };
  }
  if (mode.value === 'preview') {
    const p = await loadPreview();
    const ls = localState();
    return {
      suggested: p.edition.suggestedCategories,
      categories: CATEGORIES.map((c) => {
        const its = p.items.filter((i) => i.categories.includes(c.id as Item['categories'][number]));
        const scan = p.edition.scans.find((s) => s.id === c.id);
        return {
          id: c.id as CategorySummary['id'], total: its.length, unread: its.filter((i) => !(ls[i.id]?.read ?? i.read)).length,
          followed: true, favorite: false,
          status: scan ?? { id: c.id as CategorySummary['id'], state: 'not-scanned', note: '', checkedAt: null, itemCount: 0, failedSources: [] },
        };
      }),
    };
  }
  return raw('/api/categories');
}

export interface ItemFilter {
  category?: string; q?: string; free?: boolean; oss?: boolean; local?: boolean; fits?: boolean;
  unread?: boolean; saved?: boolean; later?: boolean; since?: string; edition?: string; limit?: number;
}

function filterItems(list: Item[], f: ItemFilter): Item[] {
    const q = f.q?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
    return list.filter((i) =>
      (!f.category || i.categories.includes(f.category as Item['categories'][number])) &&
      (!f.free || i.pricing === 'free' || i.pricing === 'open-source') &&
      (!f.oss || i.pricing === 'open-source') && (!f.local || i.runsLocally === true) &&
      (!f.fits || i.hardware?.fitsOwnerGpu === 'yes' || i.hardware?.fitsOwnerGpu === 'tight') &&
      (!f.unread || !i.read) && (!f.saved || i.saved) && (!f.later || i.readLater) &&
      (!f.since || i.firstSeenAt > f.since) &&
      (!f.edition || i.editionDate === f.edition) &&
      q.every((t) => `${i.title} ${i.whatChanged ?? ''} ${i.whyItMatters ?? ''}`.toLowerCase().includes(t)),
    ).sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt) || b.significance - a.significance).slice(0, f.limit ?? 60);
}

export async function getItems(f: ItemFilter): Promise<Item[]> {
  if (mode.value === 'hosted') return filterItems(hosted.allItems(), f);
  if (mode.value === 'preview') return filterItems((await loadPreview()).items.map(withLocal), f);
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== false && v !== '') params.set(k, String(v));
  return (await raw<{ items: Item[] }>(`/api/items?${params}`)).items;
}

export async function getItem(id: string): Promise<Item> {
  if (mode.value === 'hosted') {
    const it = hosted.allItems().find((i) => i.id === id);
    if (!it) throw new ApiError(404, 'not_found', 'That article is not in the stored editions.');
    return it;
  }
  if (mode.value === 'preview') {
    const it = (await loadPreview()).items.find((i) => i.id === id);
    if (!it) throw new ApiError(404, 'not_found', 'That article is not in this edition.');
    return withLocal(it);
  }
  return (await raw<{ item: Item }>(`/api/items/${id}`)).item;
}

/** Optimistic state change; queued for sync when offline. */
export async function setItemState(id: string, patch: Patch['patch']): Promise<void> {
  if (mode.value === 'hosted') {
    await hosted.setItemState(id, patch);
    lastSync.value = new Date().toISOString();
    return;
  }
  if (mode.value === 'preview') {
    const s = localState();
    s[id] = { ...(s[id] ?? {}), ...patch };
    localStorage.setItem(LOCAL_STATE, JSON.stringify(s));
    return;
  }
  try {
    if (!online.value) throw new Error('offline');
    await raw(`/api/items/${id}/state`, { method: 'POST', body: JSON.stringify(patch) });
    localStorage.setItem('relay:last-sync', new Date().toISOString());
    lastSync.value = new Date().toISOString();
  } catch {
    const q = readQueue().filter((p) => !(p.id === id && Object.keys(p.patch).every((k) => k in patch)));
    q.push({ id, patch });
    localStorage.setItem(QUEUE, JSON.stringify(q));
    pendingSync.value = q.length;
  }
}

export const getEditions = () => mode.value === 'hosted'
  ? Promise.resolve({ editions: hosted.editionList().map((e) => ({ date: e.date, issue: e.issue, status: e.status, origin: e.origin, new_count: e.newCount, model: e.model })) })
  : mode.value === 'preview'
  ? loadPreview().then((p) => ({ editions: [{ date: p.edition.date, issue: p.edition.issue, status: p.edition.status, origin: p.edition.origin, new_count: p.edition.newCount, model: p.edition.model }] }))
  : raw<{ editions: { date: string; issue: number; status: string; origin: string; new_count: number; model: string }[] }>('/api/editions');

export const getEdition = (date: string) => mode.value === 'hosted'
  ? (async () => {
      const d = hosted.editionDoc(date);
      if (!d) throw new ApiError(404, 'not_found', 'No edition for that date.');
      const st = hosted.itemState();
      return { edition: d.edition, items: d.items.map((i) => ({ ...i, read: false, saved: false, readLater: false, ...(st[i.id] ?? {}) })) };
    })()
  : mode.value === 'preview'
  ? loadPreview().then((p) => ({ edition: p.edition, items: p.items.map(withLocal) }))
  : raw<{ edition: Edition; items: Item[] }>(`/api/edition/${date}`);

export const getArchive = (cat: string) => mode.value === 'hosted'
  ? Promise.resolve({ archive: hosted.editionList().map((e) => ({ e, s: e.scans.find((x) => x.id === cat) })).filter((x) => x.s)
      .map(({ e, s }) => ({ date: e.date, issue: e.issue, state: s!.state, note: s!.note, item_count: s!.itemCount, failed_sources: JSON.stringify(s!.failedSources) })) })
  : mode.value === 'preview'
  ? loadPreview().then((p) => {
      const s = p.edition.scans.find((x) => x.id === cat);
      return { archive: s ? [{ date: p.edition.date, issue: p.edition.issue, state: s.state, note: s.note, item_count: s.itemCount, failed_sources: JSON.stringify(s.failedSources) }] : [] };
    })
  : raw<{ archive: { date: string; issue: number; state: string; note: string; item_count: number; failed_sources: string }[] }>(`/api/categories/${cat}/archive`);

export const setCategoryPrefs = (cat: string, patch: { followed?: boolean; favorite?: boolean }) =>
  mode.value === 'hosted' ? hosted.setPrefs({ categories: { ...hosted.getPrefs().categories, [cat]: { ...(hosted.getPrefs().categories[cat] ?? {}), ...patch } } })
  : mode.value === 'preview' ? Promise.resolve() : raw(`/api/categories/${cat}/prefs`, { method: 'POST', body: JSON.stringify(patch) });

export const visit = async (): Promise<{ previous: string | null }> => {
  if (mode.value === 'live') return raw<{ previous: string | null }>('/api/visit', { method: 'POST' });
  if (mode.value === 'hosted') { const previous = hosted.getPrefs().lastVisit; void hosted.setPrefs({ lastVisit: new Date().toISOString() }); return { previous }; }
  try { return { previous: localStorage.getItem('relay:last-visit') }; } catch { return { previous: null }; }
};
export const getRecap = () => mode.value === 'hosted'
  ? Promise.resolve({ items: hosted.allItems().filter((i) => i.status !== 'rumor' && i.firstSeenAt > new Date(Date.now() - 7 * 86400_000).toISOString()).sort((a, b) => b.significance - a.significance), editions: [] })
  : mode.value === 'preview'
  ? loadPreview().then((p) => ({ items: p.items.map(withLocal).filter((i) => i.status !== 'rumor').sort((a, b) => b.significance - a.significance), editions: [] }))
  : raw<{ items: Item[]; editions: unknown[] }>('/api/recap');

export const getWatchlist = () => mode.value === 'hosted' ? Promise.resolve({ keywords: hosted.getPrefs().watchlist }) : mode.value === 'preview' ? Promise.resolve({ keywords: [] as string[] }) : raw<{ keywords: string[] }>('/api/watchlist');
export const putWatchlist = async (keywords: string[]) => {
  if (mode.value === 'hosted') { const k = [...new Set(keywords.map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 2))].slice(0, 50); await hosted.setPrefs({ watchlist: k }); return { keywords: k }; }
  return raw<{ keywords: string[] }>('/api/watchlist', { method: 'PUT', body: JSON.stringify({ keywords }) });
};
export const putProfile = async (profile: string) => {
  if (mode.value === 'hosted') { const p = profile.trim().slice(0, 1500); await hosted.setPrefs({ profile: p }); return { profile: p }; }
  return raw<{ profile: string }>('/api/profile', { method: 'PUT', body: JSON.stringify({ profile }) });
};
export const getProfile = () => mode.value === 'hosted' ? Promise.resolve({ profile: hosted.getPrefs().profile }) : mode.value === 'preview' ? Promise.resolve({ profile: '' }) : raw<{ profile: string }>('/api/profile');

export interface SourceRow {
  id: string; name: string; homepage: string; feed_url: string | null; fetch: string; categories: string[]; kind: string;
  reliability: string; enabled: number; custom: number; last_checked_at: string | null; last_ok_at: string | null;
  last_status: string | null; last_error: string | null; fail_count: number;
}
export const getSources = () => raw<{ sources: SourceRow[] }>('/api/sources');
export const patchSource = (id: string, enabled: boolean) => raw(`/api/sources/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
export const addSource = (s: { name: string; homepage: string; feedUrl: string; categories: string[]; kind: string; reliability: string }) =>
  raw<{ id: string }>('/api/sources', { method: 'POST', body: JSON.stringify(s) });
export const runCollector = () => raw<{ processed: number }>('/api/collect?force=1', { method: 'POST' });

export const getStatus = () => raw<Record<string, any>>('/api/status');
export const getNotifications = () => mode.value === 'preview' || mode.value === 'hosted' ? Promise.resolve({ notifications: [] }) : raw<{ notifications: { id: string; kind: string; title: string; body: string; link: string | null; created_at: string; read_at: string | null }[] }>('/api/notifications');
export const markNotificationsRead = () => raw('/api/notifications/read', { method: 'POST' });

export const pushKey = () => raw<{ key: string | null }>('/api/push/key');
export const pushSubscribe = (sub: PushSubscriptionJSON) => raw('/api/push/subscribe', { method: 'POST', body: JSON.stringify(sub) });
export const pushUnsubscribe = (endpoint: string) => raw('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) });
export const pushTest = () => raw<{ sent: number; failed: number; pruned: number }>('/api/push/test', { method: 'POST' });

export const ask = async (question: string, articleId: string | null, category: string | null, threadId: string | null) =>
  mode.value === 'hosted' ? { job: await hosted.ask(question, articleId, category, threadId) }
  : raw<{ job: AskJob }>('/api/ask', { method: 'POST', body: JSON.stringify({ question, articleId, category, threadId }) });
export const getJob = async (id: string) => mode.value === 'hosted' ? { job: await hosted.getJob(id) } : raw<{ job: AskJob }>(`/api/ask/${id}`);
export const listJobs = async (thread?: string) => mode.value === 'hosted' ? { jobs: await hosted.listJobs(thread) } : raw<{ jobs: AskJob[] }>(`/api/ask${thread ? `?thread=${thread}` : ''}`);
export const stopJob = (id: string) => { if (mode.value === 'hosted') hosted.stopJob(id); };
/** True where the assistant can answer (Worker connected, or Claude in the host page). */
export const canAsk = () => mode.value === 'live' || mode.value === 'hosted';

export const previewNote = async () => (mode.value === 'preview' ? (await loadPreview()).note : null);
