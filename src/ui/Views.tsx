import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Edition, Item } from '../../shared/schema.ts';
import * as api from '../app/api.ts';
import { previousVisit, refreshAll, refreshInbox, refreshSaved, savedCount } from '../app/store.ts';
import { catName, fmtDate, fmtDay, fmtTime, issueLabel, relTime } from '../app/format.ts';
import { replaceRoute, route } from '../app/router.ts';
import { ArticleRows } from './Article.tsx';
import { FilterChips, NO_FILTERS } from './Topics.tsx';
import { STATE_SHORT, SyncLine, TopBar } from './Shell.tsx';

export function Saved() {
  const [tab, setTab] = useState<'saved' | 'later'>(route.value.query.get('tab') === 'later' ? 'later' : 'saved');
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    setItems(null);
    api.getItems(tab === 'saved' ? { saved: true, limit: 100 } : { later: true, limit: 100 }).then(setItems).catch(() => setItems([]));
    void refreshSaved();
  }, [tab]);
  return (
    <>
      <TopBar title="Saved" />
      <div class="topics-intro">
        <div><span class="big-figure" aria-hidden="true">{savedCount.value}</span><p style={{ margin: '10px 0 0', fontWeight: 600 }}>saved for keeps</p></div>
      </div>
      <div class="tabs" role="tablist" aria-label="Lists">
        <button class="tab" role="tab" aria-selected={tab === 'saved'} onClick={() => setTab('saved')}>Saved</button>
        <button class="tab" role="tab" aria-selected={tab === 'later'} onClick={() => setTab('later')}>Read later</button>
      </div>
      {items === null ? <p class="micro" role="status">Loading…</p> : items.length === 0 ? (
        <div class="empty">
          <h3>{tab === 'saved' ? 'Nothing saved yet.' : 'Your read-later list is empty.'}</h3>
          <p>{tab === 'saved' ? 'Open any article and choose Save. Saved articles stay available offline.' : 'Choose Read later on an article to queue it here.'}</p>
          <a class="btn" href="#/today">Open today’s edition</a>
        </div>
      ) : <ArticleRows items={items} from="saved" split />}
      <SyncLine />
    </>
  );
}

export function Search() {
  const [q, setQ] = useState(route.value.query.get('q') ?? '');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const term = q.trim();
    const any = Object.values(filters).some(Boolean);
    if (!term && !any) { setItems(null); return; }
    const t = setTimeout(() => {
      setErr(null);
      api.getItems({ q: term || undefined, ...filters, limit: 60 }).then(setItems).catch((e) => setErr(e.message));
      replaceRoute(`#/search${term ? `?q=${encodeURIComponent(term)}` : ''}`);
    }, 220);
    return () => clearTimeout(t);
  }, [q, filters]);
  return (
    <>
      <TopBar title="Search" back="#/today" />
      <form class="search-bar" role="search" onSubmit={(e) => e.preventDefault()}>
        <label for="q" class="sr-only">Search all articles</label>
        <input id="q" ref={input} class="input" type="search" value={q} placeholder="Search headlines, summaries and sources" enterKeyHint="search" autocomplete="off" onInput={(e) => setQ(e.currentTarget.value)} />
        <FilterChips value={filters} onChange={setFilters} />
      </form>
      {err && <p class="banner"><strong>Search failed.</strong> {err}</p>}
      {items === null ? <div class="empty"><p>Search covers every edition: titles, what changed, why it matters and source names. Filters work without a search term.</p></div>
        : items.length === 0 ? <div class="empty"><h3>No matches.</h3><p>Try a shorter term, or clear a filter.</p></div>
        : <><p class="micro muted">{items.length} result{items.length === 1 ? '' : 's'}</p><ArticleRows items={items} numbered={false} split /></>}
    </>
  );
}

export function Since() {
  const [items, setItems] = useState<Item[] | null>(null);
  const since = previousVisit.value;
  useEffect(() => { if (since) api.getItems({ since, limit: 100 }).then(setItems).catch(() => setItems([])); else setItems([]); }, [since]);
  return (
    <>
      <TopBar title="Since last visit" back="#/today" />
      <p class="micro muted" style={{ marginTop: '14px' }}>{since ? `Everything added after ${fmtDate(since)}, ${fmtTime(since)}.` : 'This is your first visit on this device.'}</p>
      {items === null ? <p class="micro" role="status">Loading…</p> : items.length === 0 ? <div class="empty"><h3>You are up to date.</h3><p>Nothing new arrived since your last visit.</p></div> : <ArticleRows items={items} split />}
    </>
  );
}

export function Recap() {
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => { api.getRecap().then((r) => setItems(r.items)).catch(() => setItems([])); }, []);
  const byCat = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const it of items ?? []) { const c = it.categories[0]!; m.set(c, [...(m.get(c) ?? []), it]); }
    return [...m.entries()];
  }, [items]);
  return (
    <>
      <TopBar title="Seven days" back="#/today" />
      <div class="topics-intro"><div><span class="big-figure" aria-hidden="true">{items?.length ?? 0}</span><p style={{ margin: '10px 0 0', fontWeight: 600 }}>verified discoveries in the last seven days</p></div></div>
      {items === null ? <p class="micro" role="status">Loading…</p> : items.length === 0 ? <div class="empty"><p>No verified items in the last seven days.</p></div> :
        byCat.map(([c, its]) => <section><div class="section-head"><h2>{catName(c)}</h2><span class="micro muted">{its.length}</span></div><ArticleRows items={its} numbered={false} /></section>)}
    </>
  );
}

export function Archive() {
  const [eds, setEds] = useState<Awaited<ReturnType<typeof api.getEditions>>['editions'] | null>(null);
  useEffect(() => { api.getEditions().then((r) => setEds(r.editions)).catch(() => setEds([])); }, []);
  return (
    <>
      <TopBar title="Past editions" back="#/today" />
      <ul class="rows" style={{ marginTop: '8px' }}>
        {eds === null ? <li class="micro" role="status">Loading…</li> : eds.length === 0 ? <li class="empty"><p>No editions yet.</p></li> : eds.map((e) => (
          <li class="row">
            <a class="row-btn" href={`#/archive/${e.date}`}>
              <span class="row-num">{String(e.issue).padStart(3, '0')}</span>
              <span class="row-title">{fmtDay(e.date)}</span>
              <span class="row-side">{e.new_count} new</span>
              <span class="row-meta micro muted">{e.status === 'complete' ? 'Complete' : e.status === 'partial' ? 'Partial scan' : 'Failed'}{e.origin === 'feed' ? ', feed collector (unsummarised)' : e.origin === 'seed' ? ', seed edition' : ''}</span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

export function EditionView({ date }: { date: string }) {
  const [data, setData] = useState<{ edition: Edition; items: Item[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.getEdition(date).then(setData).catch((e) => setErr(e.message)); }, [date]);
  return (
    <>
      <TopBar title={data ? issueLabel(data.edition.issue) : 'Edition'} back="#/archive" />
      {err && <div class="empty"><h3>Edition not found.</h3><p>{err}</p></div>}
      {data && (
        <>
          <header class="cat-head">
            <span class="micro">{fmtDay(data.edition.date)}</span>
            <h1>{data.edition.newCount} discoveries</h1>
            <p class="micro">Researched by {data.edition.model}, published {fmtTime(data.edition.publishedAt)}. {data.edition.notes}</p>
          </header>
          <ArticleRows items={data.items.filter((i) => i.status !== 'rumor')} split />
          <div class="section-head"><h2>Scan status</h2></div>
          <dl class="kv">
            {data.edition.scans.map((s) => <><dt>{catName(s.id)}</dt><dd>{STATE_SHORT[s.state]}{s.note ? `. ${s.note}` : ''}</dd></>)}
          </dl>
        </>
      )}
    </>
  );
}

export function Inbox() {
  const [list, setList] = useState<Awaited<ReturnType<typeof api.getNotifications>>['notifications'] | null>(null);
  useEffect(() => {
    api.getNotifications().then((r) => {
      setList(r.notifications);
      if (api.mode.value === 'live' && r.notifications.some((n) => !n.read_at)) void api.markNotificationsRead().then(refreshInbox);
    }).catch(() => setList([]));
  }, []);
  return (
    <>
      <TopBar title="Inbox" back="#/today" />
      {list === null ? <p class="micro" role="status">Loading…</p> : list.length === 0 ? <div class="empty"><h3>No notifications.</h3><p>The daily edition, watchlist matches and assistant answers appear here.</p></div> : (
        <ul class="rows">
          {list.map((n) => (
            <li class={`row ${n.read_at ? 'read' : ''}`}>
              <a class="row-btn" href={n.link ?? '#/today'}>
                <span class="row-num">{!n.read_at && <span class="row-unread" aria-label="Unread" />}</span>
                <span class="row-title">{n.title}</span>
                <span class="row-side">{relTime(n.created_at)}</span>
                <span class="row-meta micro muted">{n.body}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function Login() {
  const [p, setP] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div class="theme-today" style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 'calc(24px + var(--sat)) 20px calc(24px + var(--sab))' }}>
      <form style={{ width: 'min(420px, 100%)' }} onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { await api.login(p.trim()); await refreshAll(); } catch (x) { setErr(x instanceof api.ApiError && x.status === 429 ? x.message : 'That passphrase is not right. Check it and try again.'); } finally { setBusy(false); }
      }}>
        <div class="masthead grain" style={{ margin: '0 0 22px', padding: '14px 18px' }}>
          <h1 class="masthead-word" style={{ fontSize: 'min(26vw, 140px)', margin: 0 }} aria-label="RELAY">{'RELAY'.split('').map((c) => <span aria-hidden="true">{c}</span>)}</h1>
        </div>
        <div class="field">
          <label for="pass">Owner passphrase</label>
          <input id="pass" class="input" type="password" autocomplete="current-password" value={p} onInput={(e) => setP(e.currentTarget.value)} required />
        </div>
        {err && <p class="micro" role="alert" style={{ color: 'var(--vermilion)' }}>{err}</p>}
        <button class="btn accent" style={{ width: '100%' }} disabled={busy || !p}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p class="micro muted" style={{ marginTop: '16px' }}>RELAY is private to its owner. The passphrase was created on the setup page during activation.</p>
      </form>
    </div>
  );
}

export function Unconfigured() {
  return (
    <div class="theme-today" style={{ minHeight: '100dvh', padding: 'calc(32px + var(--sat)) 22px' }}>
      <div style={{ maxWidth: '60ch' }}>
        <h1 class="topbar-title" style={{ fontSize: '2.4rem' }}>RELAY needs one more step</h1>
        <p>The server is running, but no owner passphrase has been set. Open the setup page, generate your secrets, and paste them into the Cloudflare dashboard.</p>
        <a class="btn accent" href="/setup.html">Open setup</a>
      </div>
    </div>
  );
}
