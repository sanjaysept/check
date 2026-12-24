import { signal } from '@preact/signals';

export type Volume = 'today' | 'topics' | 'saved';
export interface Route { name: string; params: Record<string, string>; query: URLSearchParams; volume: Volume }

function parse(hash: string): Route {
  const [path = '', qs = ''] = hash.replace(/^#/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  const query = new URLSearchParams(qs);
  const [a, b] = parts;
  switch (a) {
    case 'topics': return b ? { name: 'category', params: { id: b }, query, volume: 'topics' } : { name: 'topics', params: {}, query, volume: 'topics' };
    case 'saved': return { name: 'saved', params: {}, query, volume: 'saved' };
    case 'article': return { name: 'article', params: { id: b ?? '' }, query, volume: (query.get('from') as Volume) ?? 'today' };
    case 'search': return { name: 'search', params: {}, query, volume: 'today' };
    case 'settings': return { name: 'settings', params: {}, query, volume: 'today' };
    case 'recap': return { name: 'recap', params: {}, query, volume: 'today' };
    case 'since': return { name: 'since', params: {}, query, volume: 'today' };
    case 'archive': return b ? { name: 'edition', params: { date: b }, query, volume: 'today' } : { name: 'archive', params: {}, query, volume: 'today' };
    case 'inbox': return { name: 'inbox', params: {}, query, volume: 'today' };
    case 'ask': return { name: 'today', params: { thread: b ?? '' }, query, volume: 'today' };
    default: return { name: 'today', params: {}, query, volume: 'today' };
  }
}

export const route = signal<Route>(parse(typeof location === 'undefined' ? '' : location.hash));
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    if (!memory) { route.value = parse(location.hash); return; }
    // A host frame may still let a link change the hash: follow it, then keep routing in memory.
    if (location.hash.startsWith('#/') && location.hash !== current) go(location.hash);
  });
}

// Memory routing: inside a sandboxed host frame (the claude.ai artifact), the
// address bar's hash is not ours to change, so routes live in memory instead.
let memory = false;
let current = '#/today';
const stack: string[] = [];
export function useMemoryRouting(): void {
  if (memory) return;
  memory = true;
  current = '#/today';
  route.value = parse(current);
  // Window capture runs before anything registered on the document or below.
  window.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href^="#/"]');
    if (!a || e.button !== 0) return;
    e.preventDefault();
    go(a.getAttribute('href')!);
  }, true);
}
export const go = (hash: string) => {
  if (memory) {
    if (hash === current) return;
    stack.push(current);
    if (stack.length > 50) stack.shift();
    current = hash;
    route.value = parse(hash);
    return;
  }
  if (location.hash !== hash) location.hash = hash;
};
/** Where the app is now, whether the address bar or memory holds it. */
export const here = () => (memory ? current : location.hash || '#/today');
export const goBack = (fallback: string) => {
  if (memory) {
    const prev = stack.pop();
    current = prev ?? fallback;
    route.value = parse(current);
    return;
  }
  if (history.length > 1) history.back(); else go(fallback);
};
/** Update the current address without a new history entry (search terms). */
export const replaceRoute = (hash: string) => {
  if (memory) { current = hash; return; }
  history.replaceState(null, '', hash);
};
export const VOLUMES: Volume[] = ['today', 'topics', 'saved'];
export const volumeHref: Record<Volume, string> = { today: '#/today', topics: '#/topics', saved: '#/saved' };
