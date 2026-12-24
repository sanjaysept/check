import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { CATEGORIES } from '../../shared/categories.ts';
import { VOLUMES, go, goBack, route, volumeHref, type Volume } from '../app/router.ts';
import { categories, latest, reducedMotion, savedCount, totalUnread, unreadInbox } from '../app/store.ts';
import { DOCK_WIDTH, desk, docked, indexWidth, roomy, showIndex, spineWidth } from '../app/layout.ts';
import * as api from '../app/api.ts';
import { pad2, relTime } from '../app/format.ts';
import { volumeStep } from './Research.tsx';
import { Keys, keysOpen } from './Keys.tsx';
import { DotMark, IconBack, IconBell, IconSearch, IconSettings } from './icons.tsx';

const TITLES: Record<Volume, string> = { today: 'Today', topics: 'Topics', saved: 'Saved' };
const THEME: Record<Volume, string> = { today: 'theme-today', topics: 'theme-topics', saved: 'theme-saved' };

function countFor(v: Volume): number | null {
  if (v === 'today') return latest.value?.edition?.newCount ?? null;
  if (v === 'topics') return totalUnread.value;
  return savedCount.value;
}

function Spines({ current }: { current: Volume }) {
  return (
    <nav class="spines" aria-label="Volumes">
      {VOLUMES.map((v, i) => (
        <a class={`spine ${THEME[v]}`} href={volumeHref[v]} aria-current={current === v ? 'page' : undefined} aria-label={`${TITLES[v]}${countFor(v) !== null ? `, ${countFor(v)}` : ''}`}>
          <DotMark class="spine-mark" />
          <span class="spine-title" aria-hidden="true">{TITLES[v]}</span>
          <span class="spine-foot" aria-hidden="true">
            <span class="spine-count">{countFor(v) ?? '—'}</span>
            <span class="spine-num">Vol. {i + 1}</span>
          </span>
        </a>
      ))}
    </nav>
  );
}

function PhoneNav({ current }: { current: Volume }) {
  return (
    <nav class="phone-nav" aria-label="Volumes">
      {VOLUMES.map((v) => (
        <a class={THEME[v]} href={volumeHref[v]} aria-current={current === v ? 'page' : undefined}>
          {TITLES[v]} <span class="count" aria-label={`, ${countFor(v) ?? 0}`}>{countFor(v) ?? ''}</span>
        </a>
      ))}
    </nav>
  );
}

/** The narrow navigation index: beside the cover on an iPad, beside most pages on a PC. */
function Index() {
  const byId = new Map(categories.value.map((c) => [c.id, c]));
  const fav = CATEGORIES.filter((c) => byId.get(c.id as never)?.favorite);
  const rest = CATEGORIES.filter((c) => !byId.get(c.id as never)?.favorite);
  const item = (c: (typeof CATEGORIES)[number]) => {
    const s = byId.get(c.id as never);
    const state = s?.status.state;
    const live = volumeStep(c.id);
    return (
      <li>
        <a href={`#/topics/${c.id}`} aria-current={route.value.params.id === c.id && route.value.name === 'category' ? 'page' : undefined}>
          <span class="index-num">{c.num}</span>
          <span class="index-name">{c.short}</span>
          <span class={`index-count ${!s?.unread ? 'zero' : ''}`}>{s?.unread ?? 0}<span class="sr-only"> unread</span></span>
          {live ? <span class={`index-state live ${live.step}`}>{live.text}</span> : state && state !== 'updates' && <span class={`index-state ${state === 'failed' ? 'failed' : ''}`}>{STATE_SHORT[state]}</span>}
        </a>
      </li>
    );
  };
  return (
    <nav class="index" aria-label="Topic index">
      {fav.length > 0 && <><h2>Favourites</h2><ul class="index-list" style={{ marginBottom: '22px' }}>{fav.map(item)}</ul></>}
      <h2>Fourteen volumes</h2>
      <ul class="index-list">{rest.map(item)}</ul>
      <p class="micro" style={{ color: 'var(--ash)', marginTop: '18px' }}>
        <a href="#/search">Search everything</a><br /><a href="#/recap">Seven-day recap</a><br /><a href="#/archive">Past editions</a>
      </p>
      {desk.value && <button class="link-btn index-keys" onClick={() => { keysOpen.value = true; }}>Keyboard shortcuts</button>}
    </nav>
  );
}

export const STATE_SHORT: Record<string, string> = {
  updates: 'New today', quiet: 'No significant updates', partial: 'Partly scanned', failed: 'Scan failed', 'not-scanned': 'Not scanned yet',
};

export function TopBar({ title, back, children }: { title: string; back?: string; children?: ComponentChildren }) {
  return (
    <div class="topbar">
      {back !== undefined && (
        <button class="icon-btn" aria-label="Back" onClick={() => goBack(back)}><IconBack /></button>
      )}
      <h1 class="topbar-title">{title}</h1>
      {children}
      <a class="icon-btn" href="#/search" aria-label="Search"><IconSearch /></a>
      <a class="icon-btn" href="#/inbox" aria-label={`Notifications${unreadInbox.value ? `, ${unreadInbox.value} unread` : ''}`} style={{ position: 'relative' }}>
        <IconBell />{unreadInbox.value > 0 && <span class="badge" aria-hidden="true">{unreadInbox.value}</span>}
      </a>
      <a class="icon-btn" href="#/settings" aria-label="Settings"><IconSettings /></a>
    </div>
  );
}

export function SyncLine() {
  const last = api.lastSync.value ?? localStorage.getItem('relay:last-download');
  return (
    <p class="micro muted" style={{ margin: '28px 0 0' }} aria-live="polite">
      {api.online.value ? 'Online' : 'Offline, reading the last downloaded edition'}
      {last ? `. Last sync ${relTime(last)}` : ''}
      {api.pendingSync.value ? `. ${api.pendingSync.value} change${api.pendingSync.value === 1 ? '' : 's'} waiting to sync` : ''}.
    </p>
  );
}

/** Horizontal swipe between the three volumes, without blocking native vertical scroll. */
function useVolumeSwipe(el: { current: HTMLElement | null }, current: Volume) {
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let sx = 0, sy = 0, st = 0, active = false;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const t = e.target as HTMLElement;
      if (t.closest('.filters, input, textarea, .tabs, [data-noswipe]')) return;
      active = true; sx = e.clientX; sy = e.clientY; st = performance.now();
    };
    const up = (e: PointerEvent) => {
      if (!active) return;
      active = false;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) < 90 || Math.abs(dx) < Math.abs(dy) * 2.2 || performance.now() - st > 600) return;
      const i = VOLUMES.indexOf(current);
      const next = VOLUMES[i + (dx < 0 ? 1 : -1)];
      if (next && ['today', 'topics', 'saved'].includes(route.value.name)) go(volumeHref[next]);
    };
    const cancel = () => { active = false; };
    node.addEventListener('pointerdown', down, { passive: true });
    node.addEventListener('pointerup', up, { passive: true });
    node.addEventListener('pointercancel', cancel, { passive: true });
    return () => { node.removeEventListener('pointerdown', down); node.removeEventListener('pointerup', up); node.removeEventListener('pointercancel', cancel); };
  }, [current]);
}

export function Shell({ children }: { children: ComponentChildren }) {
  const r = route.value;
  const v = r.volume;
  const vol = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const key = `${r.name}:${JSON.stringify(r.params)}`;
  useVolumeSwipe(vol, v);
  useEffect(() => { document.body.dataset.volume = v; }, [v]);

  // New page: start at the top of the scroller (native scroll is the source of truth).
  useEffect(() => {
    if (matchMedia('(max-width: 699px), (max-height: 500px)').matches) window.scrollTo(0, 0); else scroller.current?.scrollTo(0, 0);
    // On a PC the page takes the focus, so Space, Page Down and the arrows scroll it at once.
    // Not on the first page: RELAY may stand beside a chat that is being typed in.
    if (first.current) first.current = false;
    else if (desk.value && !document.activeElement?.closest('input, textarea, .assistant')) scroller.current?.focus({ preventScroll: true });
    document.title = `RELAY: ${r.name === 'today' ? 'Today' : r.name.charAt(0).toUpperCase() + r.name.slice(1)}`;
  }, [key]);

  const room = desk.value ? { '--spine-w': `${spineWidth.value}px`, '--index-w': `${indexWidth.value}px`, right: docked.value ? `${DOCK_WIDTH}px` : 0 } : undefined;
  return (
    <div class={`shell ${showIndex.value ? 'has-index' : ''} ${desk.value ? 'desk' : ''} ${roomy.value ? 'roomy' : ''}`} style={room}>
      <a class="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <Spines current={v} />
      <main class={`volume ${THEME[v]}`} ref={vol} id="main" tabIndex={-1} aria-label={`${TITLES[v]} volume`}>
        <div class="volume-scroll" ref={scroller} tabIndex={desk.value ? -1 : undefined}>
          <div class={`volume-inner ${reducedMotion.value ? '' : 'page-enter'}`} key={key}>
            {children}
          </div>
        </div>
      </main>
      {showIndex.value && <Index />}
      <PhoneNav current={v} />
      <Keys />
    </div>
  );
}

export const numberLabel = (n: number) => pad2(n);
