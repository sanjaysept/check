import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { Item } from '../../shared/schema.ts';
import { SOURCES } from '../../shared/sources.ts';
import { latest, loadError, previousVisit, reducedMotion, suggested, unreadInbox } from '../app/store.ts';
import { fmtDay, fmtTime, host, issueLabel, relTime, shortUrl } from '../app/format.ts';
import * as api from '../app/api.ts';
import { ArticleRows, StatusTags } from './Article.tsx';
import { Globe, Terrain } from './Visuals.tsx';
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

/** First sentence or two, for the cover; the article carries the full text. */
const dek = (t: string) => {
  const parts = t.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [t];
  let out = '';
  for (const p of parts) { if ((out + p).length > 240 && out) break; out += p; }
  return out.trim();
};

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
  const lead = leads[0];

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

  const globeLabel = `Explore ${sourceHealth.ids.length} research sources`;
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
          {'RELAY'.split('').map((c) => <span aria-hidden="true">{c}</span>)}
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

      <div class="cover-field">
        <button class="count-btn" aria-expanded={showNew} aria-controls="new-discoveries" onClick={() => setShowNew(!showNew)}>
          <span class="count-num" aria-hidden="true">{String(count).padStart(2, '0')}</span>
          <span class="count-label">{ed?.newCount === 1 ? 'new discovery' : 'new discoveries'} <IconArrow class="arrow" /></span>
          <span class="sr-only">{ed?.newCount ?? 0} new discoveries. {showNew ? 'Hide' : 'Show'} them.</span>
        </button>
        <Globe nodes={sourceHealth.ids} failing={sourceHealth.failing} onTap={() => setExplore(true)} label={globeLabel} />
      </div>
      <p class="globe-caption micro muted" style={{ position: 'static', textAlign: 'right', margin: '4px 0 0' }}>
        {sourceHealth.ids.length} sources{sourceHealth.failing.length ? `, ${sourceHealth.failing.length} failing` : ''}. Tap the globe to explore.
      </p>

      <div class="expander" id="new-discoveries" data-open={showNew}>
        <div>
          <div class="section-head"><h2>New in this edition</h2><span class="micro muted">{newItems?.length ?? 0} verified</span></div>
          {newItems && newItems.length ? <ArticleRows items={newItems} /> : <p class="micro muted">Nothing verified in this edition yet.</p>}
        </div>
      </div>

      <Terrain seed={ed?.date ?? 'relay'} caption={ed ? `${issueLabel(ed.issue)} landscape, drawn from the issue date` : 'Landscape'} />

      {lead ? (
        <section class="lead" aria-labelledby="lead-title">
          <div class="lead-kicker micro"><span>Lead story</span><StatusTags it={lead} /></div>
          <h2 class="lead-title" id="lead-title"><a href={`#/article/${lead.id}`}>{lead.title}</a></h2>
          {lead.whatChanged && <p class="lead-dek">{dek(lead.whatChanged)}</p>}
          <p class="micro">Source: <a href={lead.sources[0]?.url ?? lead.canonicalUrl} target="_blank" rel="noopener noreferrer">{host(lead.sources[0]?.url ?? lead.canonicalUrl)}</a></p>
        </section>
      ) : (
        <div class="empty"><h3>No lead story yet.</h3><p>The first edition appears after the daily research runs at 08:00 IST, or after you load the seed edition.</p></div>
      )}

      {leads.length > 1 && (
        <section>
          <div class="section-head"><h2>Consequential today</h2><span class="micro muted">{leads.length} of 5</span></div>
          <ArticleRows items={leads.slice(1)} />
        </section>
      )}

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

      {explore && <SourceExplorer onClose={() => setExplore(false)} />}
    </article>
  );
}
