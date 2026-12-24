import { useEffect, useRef, useState } from 'preact/hooks';
import type { Item } from '../../shared/schema.ts';
import { currentArticle, updateItem, withPatch } from '../app/store.ts';
import { catShort, fmtDate, host } from '../app/format.ts';
import { openAssistant } from './Assistant.tsx';
import { StatusTags } from './Article.tsx';
import { IconBack, IconBookmark } from './icons.tsx';

/** First sentence or two, for the cover; the article carries the full text. */
const dek = (t: string) => {
  const parts = t.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [t];
  let out = '';
  for (const p of parts) { if ((out + p).length > 240 && out) break; out += p; }
  return out.trim();
};

/** The day's leads as one swipeable deck: native horizontal scroll that snaps to each story. */
export function LeadDeck({ items }: { items: Item[] }) {
  const track = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const on = () => setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, []);
  const to = (i: number) => {
    const el = track.current;
    el?.scrollTo({ left: i * el.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  return (
    <section class="deck" aria-labelledby="deck-title" data-noswipe>
      <div class="section-head deck-head">
        <h2 id="deck-title">Consequential today</h2>
        {items.length > 1 && (
          <div class="deck-nav">
            <span class="micro muted" role="status">{at + 1} of {items.length}</span>
            <button class="icon-btn" aria-label="Previous story" disabled={at === 0} onClick={() => to(at - 1)}><IconBack /></button>
            <button class="icon-btn" aria-label="Next story" disabled={at >= items.length - 1} onClick={() => to(at + 1)}><IconBack class="flip" /></button>
          </div>
        )}
      </div>
      <ul class="deck-track" ref={track}>
        {items.map((raw, i) => {
          const it = withPatch(raw);
          const src = it.sources[0]?.url ?? it.canonicalUrl;
          return (
            <li class="deck-card" inert={i !== at} aria-label={`Story ${i + 1} of ${items.length}`}>
              <div class="lead-kicker micro"><span>{catShort(it.categories[0] ?? '')}</span><StatusTags it={it} compact /><span class="muted">{fmtDate(it.publishedAt, { day: 'numeric', month: 'short' })}</span></div>
              <h3 class={i === 0 ? 'lead-title' : 'lead-title deck-title'}><a href={`#/article/${it.id}`}>{it.title}</a></h3>
              {it.whatChanged && <p class="lead-dek">{dek(it.whatChanged)}</p>}
              <p class="micro">Source: <a href={src} target="_blank" rel="noopener noreferrer">{host(src)}</a></p>
              <div class="actions">
                <a class="btn primary" href={`#/article/${it.id}`}>Read</a>
                <button class="btn accent" onClick={() => { currentArticle.value = it; openAssistant(); }}>Ask about this</button>
                <button class="btn" data-save aria-pressed={it.saved} onClick={() => void updateItem(it, { saved: !it.saved })}><IconBookmark filled={it.saved} />{it.saved ? 'Saved' : 'Save'}</button>
              </div>
            </li>
          );
        })}
      </ul>
      {items.length > 1 && (
        <ol class="deck-list" aria-label="Lead stories">
          {items.map((it, i) => <li><button aria-current={i === at || undefined} onClick={() => to(i)}><span class="row-num">{i + 1}</span><span class="deck-line">{it.title}</span></button></li>)}
        </ol>
      )}
      {items.length > 1 && <div class="deck-dots" aria-hidden="true">{items.map((_, i) => <span data-on={i === at || undefined} />)}</div>}
    </section>
  );
}
