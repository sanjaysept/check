import { useEffect, useState } from 'preact/hooks';
import type { Item } from '../../shared/schema.ts';
import { CATEGORIES, categoryById } from '../../shared/categories.ts';
import * as api from '../app/api.ts';
import { categories, currentCategory, refreshCategories, suggested, totalUnread } from '../app/store.ts';
import { fmtDate, fmtDay, issueLabel, shortUrl } from '../app/format.ts';
import { ArticleRows } from './Article.tsx';
import { ResearchBar, VolumeScan, volumeStep } from './Research.tsx';
import { STATE_SHORT, TopBar } from './Shell.tsx';

export function TopicsIndex() {
  useEffect(() => { currentCategory.value = null; void refreshCategories(); }, []);
  const byId = new Map(categories.value.map((c) => [c.id as string, c]));
  const sorted = [...CATEGORIES].sort((a, b) => Number(!!byId.get(b.id)?.favorite) - Number(!!byId.get(a.id)?.favorite));
  return (
    <>
      <TopBar title="Topics" />
      <div class="topics-intro">
        <div>
          <span class="big-figure" aria-hidden="true">{totalUnread.value}</span>
          <p style={{ margin: '10px 0 0', fontWeight: 600 }}>unread across the volumes you follow</p>
        </div>
        <p class="micro" style={{ margin: 0, maxWidth: '24ch', textAlign: 'right' }}>{api.mode.value === 'hosted' ? 'Each volume is scanned when you update the issue.' : 'Each volume is scanned every morning at 08:00 IST.'}</p>
      </div>
      <ResearchBar />
      <ul class="rows vol-list" aria-label="Volumes">
        {sorted.map((c) => {
          const s = byId.get(c.id);
          const state = s?.status.state ?? 'not-scanned';
          const live = volumeStep(c.id);
          return (
            <li class="cat-row">
              <a href={`#/topics/${c.id}`}>
                <span class="cat-num">{c.num}</span>
                <span class="cat-name">{c.name}{s?.favorite ? <span class="sr-only">, favourite</span> : null}</span>
                <span class={`cat-count ${!s?.unread ? 'zero' : ''}`}>{s?.unread ?? 0}<span class="sr-only"> unread</span></span>
                <span class="cat-state">
                  {live ? <span class={`live ${live.step}`}>{live.text}</span> : <span class={state === 'failed' ? 'cat-failed' : undefined}>{STATE_SHORT[state]}</span>}
                  {s && !s.followed && <span>Not followed</span>}
                  {s?.favorite && <span>Favourite</span>}
                  <span>{s?.total ?? 0} in archive</span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {suggested.value.length > 0 && (
        <section>
          <div class="section-head"><h2>Suggested volumes</h2></div>
          {suggested.value.map((s) => (
            <div class="article-section" style={{ paddingTop: '12px' }}>
              <p><strong>{s.name}.</strong> {s.rationale}</p>
              <p class="micro">{s.evidence.map((u) => <a href={u} target="_blank" rel="noopener noreferrer" style={{ marginRight: '12px' }}>{shortUrl(u)}</a>)}</p>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

type Filters = { free: boolean; oss: boolean; local: boolean; fits: boolean; unread: boolean };
const FILTER_LABEL: Record<keyof Filters, string> = { unread: 'Unread', free: 'Free only', oss: 'Open source', local: 'Runs locally', fits: 'Fits 16 GB' };

export function FilterChips({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  return (
    <div class="filters" role="group" aria-label="Filters">
      {(Object.keys(FILTER_LABEL) as (keyof Filters)[]).map((k) => (
        <button class="chip" aria-pressed={value[k]} onClick={() => onChange({ ...value, [k]: !value[k] })}>{FILTER_LABEL[k]}</button>
      ))}
    </div>
  );
}
export const NO_FILTERS: Filters = { free: false, oss: false, local: false, fits: false, unread: false };

export function CategoryPage({ id }: { id: string }) {
  const cat = categoryById(id);
  const [tab, setTab] = useState<'feed' | 'archive'>('feed');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [items, setItems] = useState<Item[] | null>(null);
  const [archive, setArchive] = useState<Awaited<ReturnType<typeof api.getArchive>>['archive'] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const summary = categories.value.find((c) => c.id === id);
  const st = summary?.status;

  useEffect(() => { currentCategory.value = id; return () => { currentCategory.value = null; }; }, [id]);
  useEffect(() => {
    setItems(null); setErr(null);
    api.getItems({ category: id, ...filters, limit: 60 }).then(setItems).catch((e) => setErr(e.message));
  }, [id, filters, st?.checkedAt]);
  useEffect(() => { if (tab === 'archive' && !archive) api.getArchive(id).then((r) => setArchive(r.archive)).catch((e) => setErr(e.message)); }, [tab, id]);

  if (!cat) return <><TopBar title="Topics" back="#/topics" /><div class="empty"><h3>That volume does not exist.</h3><p><a href="#/topics">Back to all topics</a></p></div></>;

  const setPref = async (patch: { followed?: boolean; favorite?: boolean }) => {
    try { await api.setCategoryPrefs(id, patch); await refreshCategories(); } catch (e) { setErr((e as Error).message); }
  };
  const verified = (items ?? []).filter((i) => i.status !== 'rumor');
  const rumors = (items ?? []).filter((i) => i.status === 'rumor');

  return (
    <>
      <TopBar title="Topics" back="#/topics" />
      <header class="cat-head">
        <span class="micro">Volume {cat.num}</span>
        <h1>{cat.name}</h1>
        <p>{cat.scope}</p>
        <div class="scan-line micro">
          <span><span class={`status-dot ${st?.state === 'failed' ? 'status-warn' : 'status-ok'}`} style={{ color: st?.state === 'failed' ? undefined : 'currentColor' }} />{STATE_SHORT[st?.state ?? 'not-scanned']}{st?.checkedAt ? `, ${fmtDate(st.checkedAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}` : ''}</span>
          <span>{summary?.unread ?? 0} unread of {summary?.total ?? 0}</span>
        </div>
        {st?.note && <p class="micro" style={{ marginTop: '8px' }}>{st.note}</p>}
        {st && st.failedSources.length > 0 && <p class="micro">Failed sources: {st.failedSources.join(', ')}</p>}
        <div class="actions">
          <button class="btn" aria-pressed={summary?.followed ?? true} onClick={() => setPref({ followed: !(summary?.followed ?? true) })}>{summary?.followed ?? true ? 'Following' : 'Follow'}</button>
          <button class="btn" aria-pressed={summary?.favorite ?? false} onClick={() => setPref({ favorite: !(summary?.favorite ?? false) })}>{summary?.favorite ? 'Favourite' : 'Add to favourites'}</button>
          <VolumeScan id={id} />
        </div>
      </header>
      <div class="tabs" role="tablist" aria-label="View">
        <button class="tab" role="tab" aria-selected={tab === 'feed'} onClick={() => setTab('feed')}>Feed</button>
        <button class="tab" role="tab" aria-selected={tab === 'archive'} onClick={() => setTab('archive')}>Daily archive</button>
      </div>
      {err && <p class="banner"><strong>Could not load.</strong> {err}</p>}
      {tab === 'feed' ? (
        <>
          <FilterChips value={filters} onChange={setFilters} />
          {items === null ? <p class="micro" role="status">Loading…</p> : verified.length === 0 ? (
            <div class="empty">
              <h3>{Object.values(filters).some(Boolean) ? 'Nothing matches these filters.' : 'Nothing here yet.'}</h3>
              <p>{Object.values(filters).some(Boolean) ? 'Clear a filter to see more of this volume.' : st?.state === 'quiet' ? 'The last scan found no significant updates.' : 'Items appear after the next successful scan.'}</p>
              {Object.values(filters).some(Boolean) && <button class="btn" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>}
            </div>
          ) : <ArticleRows items={verified} from="topics" split />}
          {rumors.length > 0 && <><div class="section-head"><h2>Unconfirmed reports</h2></div><ArticleRows items={rumors} numbered={false} from="topics" /></>}
        </>
      ) : (
        <ul class="rows">
          {archive === null ? <li class="micro" role="status">Loading…</li> : archive.length === 0 ? <li class="empty"><p>No scans recorded yet.</p></li> : archive.map((a) => (
            <li class="row">
              <a class="row-btn" href={`#/archive/${a.date}`}>
                <span class="row-num">{String(a.issue).padStart(3, '0')}</span>
                <span class="row-title">{fmtDay(a.date)}</span>
                <span class="row-side">{a.item_count} items</span>
                <span class="row-meta micro">{STATE_SHORT[a.state]}{a.note ? `. ${a.note}` : ''} <span class="sr-only">{issueLabel(a.issue)}</span></span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
