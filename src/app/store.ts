import { signal, computed } from '@preact/signals';
import type { CategorySummary, Item } from '../../shared/schema.ts';
import * as api from './api.ts';

export const latest = signal<api.Latest | null>(null);
export const categories = signal<CategorySummary[]>([]);
export const suggested = signal<{ name: string; rationale: string; evidence: string[] }[]>([]);
export const savedCount = signal(0);
export const unreadInbox = signal(0);
export const loadError = signal<string | null>(null);
export const previousVisit = signal<string | null>(null);
export const currentArticle = signal<Item | null>(null);
export const currentCategory = signal<string | null>(null);
export const reducedMotion = signal(typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
if (typeof matchMedia !== 'undefined') {
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (e) => { reducedMotion.value = e.matches; });
}

/** Unique unread items in followed volumes (an item can sit in several volumes). */
export const unreadItems = signal(0);
export const totalUnread = computed(() => unreadItems.value);

/** Item state cache so every view reflects read/saved changes immediately. */
export const itemPatches = signal<Record<string, Partial<Pick<Item, 'read' | 'saved' | 'readLater'>>>>({});
export const withPatch = (it: Item): Item => ({ ...it, ...(itemPatches.value[it.id] ?? {}) });

export async function updateItem(it: Item, patch: Partial<Pick<Item, 'read' | 'saved' | 'readLater'>>): Promise<void> {
  itemPatches.value = { ...itemPatches.value, [it.id]: { ...(itemPatches.value[it.id] ?? {}), ...patch } };
  if (patch.saved !== undefined) savedCount.value += patch.saved ? 1 : -1;
  await api.setItemState(it.id, patch);
  if (patch.read !== undefined) void refreshCategories();
}

export async function refreshLatest(): Promise<void> {
  try {
    latest.value = await api.getLatest();
    loadError.value = null;
    localStorage.setItem('relay:last-download', new Date().toISOString());
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Could not load the edition.';
  }
}

export async function refreshCategories(): Promise<void> {
  try {
    const r = await api.getCategories();
    categories.value = r.categories;
    suggested.value = r.suggested;
    const followed = new Set(r.categories.filter((c) => c.followed).map((c) => c.id as string));
    const unread = await api.getItems({ unread: true, limit: 100 });
    unreadItems.value = unread.filter((i) => i.categories.some((c) => followed.has(c))).length;
  } catch { /* keep previous */ }
}

export async function refreshSaved(): Promise<void> {
  try { savedCount.value = (await api.getItems({ saved: true, limit: 100 })).length; } catch { /* ignore */ }
}

export async function refreshInbox(): Promise<void> {
  try { unreadInbox.value = (await api.getNotifications()).notifications.filter((n) => !n.read_at).length; } catch { /* ignore */ }
}

export async function refreshAll(): Promise<void> {
  await Promise.all([refreshLatest(), refreshCategories(), refreshSaved(), refreshInbox()]);
}
