import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Item } from '../../shared/schema.ts';
import * as api from '../app/api.ts';
import { fmtDate } from '../app/format.ts';
import { ArticleRows } from './Article.tsx';

const DAYS = 14;
const checked = (i: Item) => i.status !== 'unverified' && i.status !== 'rumor';
const label = (d: string) => fmtDate(`${d}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'short' });

/** Fourteen days of stories by the date they were published: drag across the bars to read a day. */
export function Timeline({ end, stamp }: { end: string; stamp: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [pick, setPick] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  // The Worker answers at most 100 stories at a time.
  useEffect(() => { api.getItems({ limit: api.mode.value === 'live' ? 100 : 500 }).then(setItems).catch(() => {}); }, [end, stamp]);

  const days = useMemo(() => {
    const last = Date.parse(`${end}T12:00:00Z`);
    return Array.from({ length: DAYS }, (_, k) => {
      const date = new Date(last - (DAYS - 1 - k) * 86400_000).toISOString().slice(0, 10);
      const list = items.filter((i) => i.publishedAt?.slice(0, 10) === date).sort((a, b) => Number(checked(b)) - Number(checked(a)) || b.significance - a.significance);
      const ok = list.filter(checked).length;
      return { date, list, ok, rest: list.length - ok };
    });
  }, [items, end]);

  const max = Math.max(1, ...days.map((d) => d.list.length));
  if (!days.some((d) => d.list.length)) return null;
  // Start on the latest day that has stories.
  const at = pick ?? days.reduce((best, d, i) => (d.list.length ? i : best), DAYS - 1);
  const day = days[at]!;
  const says = `${label(day.date)}: ${day.list.length} ${day.list.length === 1 ? 'story' : 'stories'}, ${day.ok} verified`;
  const shown = all ? day.list : day.list.slice(0, 4);

  return (
    <section aria-labelledby="timeline-title">
      <div class="section-head"><h2 id="timeline-title">The last fourteen days</h2><span class="micro muted">Drag to pick a day</span></div>
      <p class="tl-now"><span class="tl-figure">{day.list.length}</span><span><strong>{label(day.date)}</strong><br /><span class="micro muted">{day.ok} verified, {day.rest} not verified</span></span></p>
      <div class="tl" data-noswipe>
        <div class="tl-bars" aria-hidden="true">
          {days.map((d, i) => (
            <span class="tl-day" data-on={i === at || undefined}>
              <span class="tl-stack">
                {d.rest > 0 && <span class="tl-bar rest" style={{ height: `${(d.rest / max) * 100}%` }} />}
                {d.ok > 0 && <span class="tl-bar ok" style={{ height: `${(d.ok / max) * 100}%` }} />}
              </span>
              <span class="tl-tick">{Number(d.date.slice(8))}</span>
            </span>
          ))}
        </div>
        <input class="tl-range" type="range" min={0} max={DAYS - 1} step={1} value={at} aria-label="Day" aria-valuetext={says}
          onInput={(e) => { setPick(Number(e.currentTarget.value)); setAll(false); }} />
      </div>
      <p class="tl-key micro muted"><span class="tl-dot ok" />Verified<span class="tl-dot rest" />Not verified</p>
      {shown.length ? <ArticleRows key={day.date} items={shown} numbered={false} /> : <p class="micro muted tl-none">No stories dated this day.</p>}
      {day.list.length > shown.length && <button class="btn tl-more" onClick={() => setAll(true)}>Show all {day.list.length}</button>}
    </section>
  );
}
