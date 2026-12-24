import { useEffect, useId, useState } from 'preact/hooks';
import { roomy } from '../app/layout.ts';
import type { Item } from '../../shared/schema.ts';
import {
  FIT_LABEL, ORIGIN_LABEL, PRICING_LABEL, STATUS_LABEL, catShort, fmtDate, host, pad2, questionWithSources,
} from '../app/format.ts';
import { currentArticle, updateItem, withPatch } from '../app/store.ts';
import { openAssistant } from './Assistant.tsx';
import { IconBookmark, IconClock, IconCopy, IconExternal } from './icons.tsx';
import * as api from '../app/api.ts';
import { go } from '../app/router.ts';

export function StatusTags({ it, compact = false }: { it: Item; compact?: boolean }) {
  return (
    <>
      <span class={`tag ${it.status === 'released' ? 'solid' : it.status === 'rumor' || it.status === 'unverified' ? 'warn' : ''}`}>{STATUS_LABEL[it.status]}</span>
      {!compact && it.pricing !== 'unknown' && <span class="tag">{PRICING_LABEL[it.pricing]}</span>}
      {!it.summarized && <span class="tag ghost">Unsummarised</span>}
      {(it.origin === 'seed' || it.origin === 'fixture') && <span class="tag ghost">{ORIGIN_LABEL[it.origin]}</span>}
    </>
  );
}

const KIND_LABEL: Record<string, string> = {
  official: 'Official', 'developer-blog': 'Dev blog', github: 'GitHub', huggingface: 'Hugging Face', paper: 'Paper', docs: 'Docs',
  demo: 'Demo', x: 'X', youtube: 'YouTube', reddit: 'Reddit', publication: 'Publication', community: 'Community',
};

const PAGE_CHECK_LABEL = {
  confirmed: 'Page opened with FireCrawl; it says this.',
  corrected: 'Page opened with FireCrawl; the summary was corrected to match it.',
  unsupported: 'Page opened with FireCrawl; it does not say this, so it is marked Not verified.',
  unreachable: 'FireCrawl could not open the page.',
} as const;

function SourceList({ refs }: { refs: Item['sources'] }) {
  return (
    <ul class="source-list">
      {refs.map((s) => (
        <li>
          <a href={s.url} target="_blank" rel="noopener noreferrer">
            <span class="src-title">{s.title}</span>
            <span class="src-host">{host(s.url)}</span>
            <span class="src-kind tag ghost">{KIND_LABEL[s.kind] ?? s.kind}{s.reliability === 'primary' ? ', primary' : s.reliability === 'community' ? ', community' : ''}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Every field the brief asks for, in reading order. */
export function ArticleBody({ item, full = false }: { item: Item; full?: boolean }) {
  const it = withPatch(item);
  const [copied, setCopied] = useState(false);
  const primary = it.sources[0]?.url ?? it.canonicalUrl;
  return (
    <div class={`article ${full ? 'full' : ''}`}>
      <div class="article-top">
        {full && (
          <>
            <div class="article-meta"><StatusTags it={it} /></div>
            <h1>{it.title}</h1>
          </>
        )}
        {it.status === 'rumor' && <p class="notice"><strong>Unconfirmed.</strong> Reported but not confirmed by the original maker. Kept apart from verified releases.</p>}
        {!it.summarized && <p class="notice">Raw feed entry. It has not been analysed yet, so the personal notes are missing. Open the original source to read it.</p>}
        {it.status === 'unverified' && it.summarized && <p class="notice">No official source confirmed this when the issue was compiled, so treat every detail as unconfirmed.</p>}
      </div>
      <div class="article-side">
        <dl class="facts">
          <dt>Published</dt><dd>{fmtDate(it.publishedAt)}{it.publishedAt && !it.dateVerified ? ' (date not verified at source)' : ''}</dd>
          <dt>Status</dt><dd>{STATUS_LABEL[it.status]}</dd>
          <dt>Access</dt><dd>{PRICING_LABEL[it.pricing]}{it.runsLocally === true ? ', runs locally' : it.runsLocally === false ? ', cloud only' : ''}</dd>
          <dt>Volumes</dt><dd>{it.categories.map(catShort).join(', ')}</dd>
          <dt>Hardware</dt>
          <dd>{it.hardware ? <>{it.hardware.summary}{it.hardware.estimate ? ' (estimate)' : ''}. {FIT_LABEL[it.hardware.fitsOwnerGpu]}.</> : 'Not stated by the source'}</dd>
          <dt>Origin</dt><dd>{ORIGIN_LABEL[it.origin]}</dd>
          {it.pageCheck && <><dt>Source check</dt><dd>{PAGE_CHECK_LABEL[it.pageCheck.state]}{it.pageCheck.note ? ` ${it.pageCheck.note}` : ''}</dd></>}
        </dl>

        <div class="actions">
          <a class="btn primary" href={primary} target="_blank" rel="noopener noreferrer"><IconExternal />Open original</a>
          <button class="btn" data-save aria-pressed={it.saved} onClick={() => updateItem(it, { saved: !it.saved })}><IconBookmark filled={it.saved} />{it.saved ? 'Saved' : 'Save'}</button>
          <button class="btn" aria-pressed={it.readLater} onClick={() => updateItem(it, { readLater: !it.readLater })}><IconClock />{it.readLater ? 'In read later' : 'Read later'}</button>
          <button class="btn" onClick={() => updateItem(it, { read: !it.read })}>{it.read ? 'Mark unread' : 'Mark read'}</button>
          <button class="btn accent" onClick={() => { currentArticle.value = it; openAssistant(); }}>Ask about this</button>
          <button class="btn" onClick={async () => {
            await navigator.clipboard?.writeText(questionWithSources(`Tell me more about: ${it.title}`, it));
            setCopied(true); setTimeout(() => setCopied(false), 1800);
          }}><IconCopy />{copied ? 'Copied' : 'Copy with sources'}</button>
        </div>
      </div>
      <div class="article-main">
        {it.whatChanged && (
          <section class="article-section"><h3>What changed</h3><p>{it.whatChanged}</p></section>
        )}
        {it.summarized && it.whyItMatters && (
          <section class="article-section"><h3>Why it matters to you</h3><p>{it.whyItMatters}</p></section>
        )}
        {it.practical.length > 0 && (
          <section class="article-section"><h3>Practical applications</h3><ul>{it.practical.map((p) => <li>{p}</li>)}</ul></section>
        )}
        {it.tryThis && (
          <section class="article-section try-this"><h3>One thing to try</h3><p>{it.tryThis}</p></section>
        )}
        <section class="article-section"><h3>Original sources</h3><SourceList refs={it.sources} /></section>
        {it.demos.length > 0 && <section class="article-section"><h3>Demonstrations</h3><SourceList refs={it.demos} /></section>}
      </div>
    </div>
  );
}

/**
 * Weather-style rows; a tap expands the article in place. With `split`, a wide window shows the
 * list and the story side by side instead: the first story stands open, and only a click or a
 * key marks one as read.
 */
export function ArticleRows({ items, numbered = true, from = 'today', openFirst = false, split = false }: { items: Item[]; numbered?: boolean; from?: string; openFirst?: boolean; split?: boolean }) {
  const [open, setOpen] = useState<string | null>(openFirst ? items[0]?.id ?? null : null);
  // A story can stand in several lists on one page, so ids carry the list's own prefix.
  const list = useId();
  const pane = split && roomy.value;
  const shown = pane ? items.find((i) => i.id === open) ?? items[0] : undefined;
  if (!items.length) return null;
  const rows = (
    <ul class="rows">
      {items.map((raw, i) => {
        const it = withPatch(raw);
        const isOpen = pane ? shown?.id === it.id : open === it.id;
        return (
          <li class={`row ${it.read ? 'read' : ''}`} key={it.id}>
            <button class="row-btn" {...(pane ? { 'aria-current': isOpen, 'aria-controls': `${list}-pane`, 'data-follow': '' } : { 'aria-expanded': isOpen, 'aria-controls': `${list}-${it.id}` })} onClick={() => {
              setOpen(isOpen && !pane ? null : it.id);
              if (!isOpen || pane) { currentArticle.value = it; if (!it.read) void updateItem(it, { read: true }); }
            }}>
              <span class="row-num">{numbered ? pad2(i + 1) : ''}</span>
              <span class="row-title">{!it.read && <span class="row-unread" aria-label="Unread" />}{it.title}</span>
              <span class="row-side">{fmtDate(it.publishedAt, { day: 'numeric', month: 'short' })}</span>
              <span class="row-meta micro">
                <StatusTags it={it} compact />
                <span>{catShort(it.categories[0] ?? '')}</span>
                <span>{host(it.sources[0]?.url ?? it.canonicalUrl)}</span>
              </span>
            </button>
            {!pane && (
              <div class="expander" id={`${list}-${it.id}`} data-open={isOpen}>
                <div>{isOpen && <ArticleBody item={it} />}{isOpen && <p class="micro"><a href={`#/article/${it.id}?from=${from}`}>Open as page</a></p>}</div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
  if (!pane || !shown) return rows;
  return (
    <div class="split">
      {rows}
      <section class="pane" id={`${list}-pane`} key={shown.id} aria-label={shown.title}>
        <h2><a href={`#/article/${shown.id}?from=${from}`}>{shown.title}</a></h2>
        <ArticleBody item={shown} />
      </section>
    </div>
  );
}

export function ArticlePage({ id }: { id: string }) {
  const [item, setItem] = useState<Item | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setItem(null); setErr(null);
    api.getItem(id).then((it) => {
      setItem(it); currentArticle.value = it;
      if (!it.read) void updateItem(it, { read: true });
    }).catch((e) => setErr(e.message));
  }, [id]);
  if (err) return <div class="empty"><h3>This article is not available offline.</h3><p>{err}</p><button class="btn" onClick={() => go('#/today')}>Back to today</button></div>;
  if (!item) return <p class="micro muted" style={{ padding: '24px 0' }}>Loading article…</p>;
  return <ArticleBody item={item} full />;
}
