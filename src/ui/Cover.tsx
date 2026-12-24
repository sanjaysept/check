import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { Item } from '../../shared/schema.ts';
import { SOURCES } from '../../shared/sources.ts';
import { latest, loadError, previousVisit, reducedMotion, suggested, unreadInbox } from '../app/store.ts';
import { fmtDay, fmtTime, issueLabel, relTime, shortUrl } from '../app/format.ts';
import { roomy } from '../app/layout.ts';
import * as api from '../app/api.ts';
import { ArticleRows } from './Article.tsx';
import { LeadDeck } from './Deck.tsx';
import { Timeline } from './Timeline.tsx';
import { Terrain } from './Visuals.tsx';
import { WorldStage } from './World.tsx';
import { IconArrow, IconBell, IconCorner, IconSearch, IconSettings } from './icons.tsx';
import { SourceExplorer } from './Sources.tsx';
import { ResearchBar } from './Research.tsx';

gsap.registerPlugin(ScrollTrigger);

const STATE_TEXT: Record<string, string> = {
  complete: 'All 14 volumes scanned', partial: 'Some sources could not be scanned', failed: 'Today’s scan failed', pending: 'Today’s scan has not run yet', running: 'Researching now', none: 'No edition yet',
};

function useCountTween(target: number) {
  const [shown, setShown] = useState(target);
  const prev = useRef(target);
  useEffect(() => {
    if (reducedMotion.value || prev.current === target) { setShown(target); prev.current = target; return; }
    const o = { v: prev.current };
    const tw = gsap.to(o, { v: target, duration: 0.9, ease: 'power3.out', onUpdate: () => setShown(Math.round(o.v)) });
    prev.current = target;
    return () => tw.kill();
  }, [target]);
  return shown;
}

export function Cover() {
  const data = latest.value;
  const ed = data?.edition ?? null;
  const [showNew, setShowNew] = useState(false);
  const [newItems, setNewItems] = useState<Item[] | null>(null);
  const [rumors, setRumors] = useState<Item[]>([]);
  const [leadsUnverified, setLeadsUnverified] = useState<Item[]>([]);
  const [sinceCount, setSinceCount] = useState<number | null>(null);
  const [explore, setExplore] = useState(false);
  const [sourceHealth, setSourceHealth] = useState<{ ids: string[]; failing: string[] }>({ ids: SOURCES.map((s) => s.id), failing: [] });
  const wordRef = useRef<HTMLDivElement>(null);
  const count = useCountTween(ed?.newCount ?? 0);
  const leads = data?.leads ?? [];

  useEffect(() => {
    if (!ed) return;
    api.getItems({ edition: ed.date, limit: 100 }).then((items) => {
      setNewItems(items.filter((i) => i.status !== 'rumor' && i.status !== 'unverified'));
      setRumors(items.filter((i) => i.status === 'rumor'));
      setLeadsUnverified(items.filter((i) => i.status === 'unverified' && i.summarized));
    }).catch(() => setNewItems([]));
    if (previousVisit.value) api.getItems({ since: previousVisit.value, limit: 100 }).then((r) => setSinceCount(r.length)).catch(() => {});
    if (api.mode.value === 'live') {
      api.getSources().then((r) => setSourceHealth({ ids: r.sources.map((s) => s.id), failing: r.sources.filter((s) => s.last_status === 'error').map((s) => s.id) })).catch(() => {});
    }
  }, [ed?.date, ed?.publishedAt]);

  // One orchestrated moment: the masthead letters rise once per session.
  useEffect(() => {
    const el = wordRef.current;
    if (!el || reducedMotion.value || sessionStorage.getItem('relay:intro')) return;
    sessionStorage.setItem('relay:intro', '1');
    const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
    tl.from(el.children, { yPercent: 110, duration: 1.1, stagger: 0.06 })
      .from('.count-num', { opacity: 0, y: 24, duration: 0.8 }, '-=0.7');
    return () => tl.kill();
  }, []);

  // Scroll-linked: the masthead condenses as the cover scrolls away (native scroll, scrubbed).
  useEffect(() => {
    const el = wordRef.current;
    if (!el) return;
    const mm = gsap.matchMedia();
    mm.add({ motion: '(prefers-reduced-motion: no-preference)', compact: '(max-width: 699px), (max-height: 500px)' }, (ctx) => {
      if (!ctx.conditions?.motion) return;
      const scroller = ctx.conditions.compact ? window : (el.closest('.volume-scroll') as HTMLElement | null) ?? window;
      gsap.to(el, { scaleY: 0.55, ease: 'none', scrollTrigger: { trigger: el, scroller, start: 'top top', end: '+=260', scrub: true } });
    });
    return () => mm.revert();
  }, [ed?.date]);

  // Touch a letter and the word springs outward from it.
  const ripple = (from: number) => {
    const el = wordRef.current;
    if (!el || reducedMotion.value) return;
    gsap.fromTo(el.children, { yPercent: 0, scaleX: 1 }, { keyframes: [{ yPercent: -9, scaleX: 1.06, duration: 0.14, ease: 'power2.out' }, { yPercent: 0, scaleX: 1, duration: 0.7, ease: 'elastic.out(1, 0.45)' }], stagger: { each: 0.045, from }, overwrite: true });
  };
  const lastRun = data?.lastSuccessfulRun?.finished_at ?? null;
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const stale = ed && ed.date !== today;
  const failedVolumes = useMemo(() => ed?.scans.filter((s) => s.state === 'failed').length ?? 0, [ed]);

  return (
    <article class="cover" aria-labelledby="masthead-word">
      <header class="masthead grain">
        <IconCorner class="corner tl" /><IconCorner class="corner tr" /><IconCorner class="corner bl" /><IconCorner class="corner br" />
        <div class="masthead-meta micro">
          <span>{ed ? issueLabel(ed.issue) : 'No issue yet'}</span>
          <span class="masthead-kicker">Private technology briefing</span>
          <nav class="masthead-tools" aria-label="Tools">
            <a class="icon-btn" href="#/search" aria-label="Search"><IconSearch /></a>
            <a class="icon-btn" href="#/inbox" aria-label={`Notifications${unreadInbox.value ? `, ${unreadInbox.value} unread` : ''}`} style={{ position: 'relative' }}>
              <IconBell />{unreadInbox.value > 0 && <span class="badge" aria-hidden="true">{unreadInbox.value}</span>}
            </a>
            <a class="icon-btn" href="#/settings" aria-label="Settings"><IconSettings /></a>
          </nav>
        </div>
        <h1 class="masthead-word" id="masthead-word" ref={wordRef} aria-label="RELAY">
          {'RELAY'.split('').map((c, i) => <span aria-hidden="true" onPointerDown={() => ripple(i)}>{c}</span>)}
        </h1>
        <div class="masthead-tag micro">
          <p>Fourteen volumes on 3D, game engines, models, agents and the open web. Every claim links to its original source.</p>
          <span>{ed ? `${ed.scans.filter((s) => s.state === 'updates' || s.state === 'quiet' || s.state === 'partial').length} of 14 reached` : ''}</span>
        </div>
      </header>

      <dl class="instrument-row">
        <div class="instrument"><dt>Edition</dt><dd>{ed ? fmtDay(ed.date) : '—'}</dd></div>
        <div class="instrument"><dt>Last successful research</dt><dd>{lastRun ? `${fmtTime(lastRun)}, ${relTime(lastRun)}` : 'None yet'}</dd></div>
        <div class="instrument">
          <dt>Research status</dt>
          <dd><span class={`status-dot ${data?.todayStatus === 'complete' ? 'status-ok' : 'status-warn'}`} />{STATE_TEXT[data?.todayStatus ?? 'pending'] ?? data?.todayStatus}{failedVolumes ? ` (${failedVolumes} failed)` : ''}</dd>
        </div>
      </dl>

      {stale && api.mode.value !== 'hosted' && <p class="banner"><strong>Showing the last good edition.</strong> Today’s edition is not available yet; {ed?.date} is shown until research succeeds.</p>}
      {loadError.value && <p class="banner"><strong>Offline.</strong> {loadError.value} You are reading the last downloaded edition.</p>}
      <ResearchBar />
      {api.mode.value === 'preview' && <p class="banner"><strong>Preview.</strong> Static preview of the seed edition. Saving is kept on this device only; the assistant and settings need the RELAY server.</p>}

      <WorldStage sources={sourceHealth.ids.length} failing={sourceHealth.failing.length} onExplore={() => setExplore(true)}>
        <button class="count-btn" aria-expanded={showNew} aria-controls="new-discoveries" onClick={() => {
          setShowNew(!showNew);
          // On a PC the list opens under both columns, so bring it into view.
          if (!showNew && roomy.value) setTimeout(() => document.getElementById('new-discoveries')?.scrollIntoView({ block: 'start', behavior: reducedMotion.value ? 'auto' : 'smooth' }), 60);
        }}>
          <span class="count-num" aria-hidden="true">{String(count).padStart(2, '0')}</span>
          <span class="count-label">{ed?.newCount === 1 ? 'new discovery' : 'new discoveries'} <IconArrow class="arrow" /></span>
          <span class="sr-only">{ed?.newCount ?? 0} new discoveries. {showNew ? 'Hide' : 'Show'} them.</span>
        </button>
      </WorldStage>

      <div class="expander" id="new-discoveries" data-open={showNew}>
        <div>
          <div class="section-head"><h2>New in this edition</h2><span class="micro muted">{newItems?.length ?? 0} verified</span></div>
          {newItems && newItems.length ? <ArticleRows items={newItems} /> : <p class="micro muted">Nothing verified in this edition yet.</p>}
        </div>
      </div>

      <Terrain seed={ed?.date ?? 'relay'} caption={ed ? `${issueLabel(ed.issue)} landscape` : 'Landscape'} />

      {leads.length > 0 ? <LeadDeck items={leads} /> : (
        <div class="empty"><h3>No lead story yet.</h3><p>{api.mode.value === 'hosted' ? 'Tap “Update now” and the first stories appear here.' : 'The first edition appears after the daily research runs at 08:00 IST, or after you load the seed edition.'}</p></div>
      )}

      {ed && <Timeline end={ed.date} stamp={ed.publishedAt} />}

      <div class="cover-side">
      <section>
        <div class="section-head"><h2>Catch up</h2></div>
        <ul class="rows">
          <li class="row"><a class="row-btn" href="#/since"><span class="row-num" /><span class="row-title">Since your last visit</span><span class="row-side">{sinceCount ?? '—'}</span></a></li>
          <li class="row"><a class="row-btn" href="#/recap"><span class="row-num" /><span class="row-title">Seven-day recap</span><span class="row-side">7 days</span></a></li>
          <li class="row"><a class="row-btn" href="#/archive"><span class="row-num" /><span class="row-title">Past editions</span><span class="row-side">Archive</span></a></li>
        </ul>
      </section>

      {leadsUnverified.length > 0 && (
        <section>
          <div class="section-head"><h2>Leads awaiting verification</h2><span class="micro muted">Not confirmed at source</span></div>
          <ArticleRows items={leadsUnverified} numbered={false} />
        </section>
      )}

      {rumors.length > 0 && (
        <section>
          <div class="section-head"><h2>Unconfirmed reports</h2><span class="micro muted">Kept apart from releases</span></div>
          <ArticleRows items={rumors} numbered={false} />
        </section>
      )}

      {suggested.value.length > 0 && (
        <section>
          <div class="section-head"><h2>Suggested new volume</h2></div>
          {suggested.value.map((s) => (
            <div class="article-section" style={{ paddingTop: '12px' }}>
              <p><strong>{s.name}.</strong> {s.rationale}</p>
              <p class="micro">{s.evidence.map((u) => <a href={u} target="_blank" rel="noopener noreferrer" style={{ marginRight: '12px' }}>{shortUrl(u)}</a>)}</p>
            </div>
          ))}
        </section>
      )}

      </div>

      {explore && <SourceExplorer onClose={() => setExplore(false)} />}
    </article>
  );
}
