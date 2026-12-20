import type { Item } from '../../shared/schema.ts';
import { categoryById } from '../../shared/categories.ts';

const TZ = 'Asia/Kolkata';
export const fmtDate = (iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  iso ? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...opts }).format(new Date(iso)) : 'Date not verified';
export const fmtTime = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) + ' IST' : '—';
export const fmtDay = (isoDate: string) => {
  const d = new Date(`${isoDate}T06:00:00Z`);
  const wd = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(d);
  const dm = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d);
  return `${wd} ${dm}`;
};
export function relTime(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
export const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
export const shortUrl = (url: string) => { try { const u = new URL(url); const path = u.pathname.replace(/\/$/, ''); return `${u.hostname.replace(/^www\./, '')}${path.length > 28 ? `${path.slice(0, 27)}…` : path}`; } catch { return url; } };
export const pad2 = (n: number) => String(n).padStart(2, '0');
export const issueLabel = (n: number) => `No. ${String(n).padStart(3, '0')}`;
export const catName = (id: string) => categoryById(id)?.name ?? id;
export const catShort = (id: string) => categoryById(id)?.short ?? id;

export const STATUS_LABEL: Record<Item['status'], string> = {
  released: 'Released', preview: 'Preview', announced: 'Announced', rumor: 'Unconfirmed', unverified: 'Not verified',
};
export const PRICING_LABEL: Record<Item['pricing'], string> = {
  free: 'Free', 'open-source': 'Open source', freemium: 'Free tier', paid: 'Paid', unknown: 'Pricing unknown',
};
export const ORIGIN_LABEL: Record<Item['origin'], string> = {
  research: 'Daily research', feed: 'Raw feed entry', seed: 'Seed edition', fixture: 'Demo fixture',
};
export const FIT_LABEL = { yes: 'Fits your 16 GB', tight: 'Tight on 16 GB', no: 'Exceeds 16 GB', unknown: 'Fit unknown' } as const;

/** Plain-text bundle for "Copy question with sources" / Open Claude fallback. */
export function questionWithSources(question: string, it: Item | null): string {
  const lines = [question.trim()];
  if (it) {
    lines.push('', `Context: "${it.title}" (${STATUS_LABEL[it.status]}, ${fmtDate(it.publishedAt)})`);
    if (it.whatChanged) lines.push(`What changed: ${it.whatChanged}`);
    lines.push('Sources:', ...it.sources.map((s) => `- ${s.title}: ${s.url}`));
  }
  lines.push('', 'Please verify against the original sources and say clearly what is uncertain.');
  return lines.join('\n');
}
