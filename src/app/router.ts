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
  window.addEventListener('hashchange', () => { route.value = parse(location.hash); });
}
export const go = (hash: string) => { if (location.hash !== hash) location.hash = hash; };
export const VOLUMES: Volume[] = ['today', 'topics', 'saved'];
export const volumeHref: Record<Volume, string> = { today: '#/today', topics: '#/topics', saved: '#/saved' };
