import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AskJob } from '../../shared/schema.ts';
import * as api from '../app/api.ts';
import { currentArticle, currentCategory, latest } from '../app/store.ts';
import { assistantOpen, desk } from '../app/layout.ts';
import { catName, fmtTime, host, questionWithSources } from '../app/format.ts';
import { Burst, IconClose, IconCopy, IconExternal, IconRefresh, IconSend, IconStop } from './icons.tsx';

const jobs = signal<AskJob[]>([]);
const busy = signal(false);
const THREAD_KEY = 'relay:thread';
const STOPPED_KEY = 'relay:stopped';

let returnFocus: HTMLElement | null = null;
/** What stands in the question box. Only the owner sends it. */
export const unsent = signal('');
export function openAssistant(question?: string) {
  if (question) unsent.value = question;
  returnFocus = document.activeElement as HTMLElement | null;
  assistantOpen.value = true;
}
export function closeAssistant() {
  assistantOpen.value = false;
  returnFocus?.focus?.();
}

const threadId = () => {
  let t = localStorage.getItem(THREAD_KEY);
  if (!t || !/^[a-f0-9]{32}$/.test(t)) { t = crypto.randomUUID().replace(/-/g, ''); localStorage.setItem(THREAD_KEY, t); }
  return t;
};
const stopped = (): string[] => { try { return JSON.parse(localStorage.getItem(STOPPED_KEY) ?? '[]'); } catch { return []; } };

const STATE_TEXT: Record<AskJob['status'], string> = {
  queued: 'Queued. Waiting for the research task to start.',
  researching: 'Researching. A Claude Code task is reading sources; answers usually take a few minutes.',
  answered: 'Answered',
  failed: 'Failed',
  timeout: 'Timed out. No answer arrived within the time limit.',
};

/** Track the on-screen keyboard so the sheet's composer is never hidden behind it. */
function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty('--kb', `${kb}px`);
      document.documentElement.classList.toggle('kb-open', kb > 80);
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update); };
  }, []);
}

function suggestionsFor(): string[] {
  const a = currentArticle.value;
  const cat = currentCategory.value;
  if (a) return [
    'Will this run on my RTX 5070 Ti with 16 GB?',
    'How would I fit this into an Unreal or Houdini pipeline?',
    'What are the limits or open questions in the sources?',
  ];
  if (cat) return [`What changed in ${catName(cat)} this week?`, `Which ${catName(cat)} tools can I run locally today?`];
  return [
    'Summarise today’s edition for an environment artist.',
    'Which of today’s releases can I try tonight for free?',
    'Research something new: what is the state of Gaussian splats in Unreal?',
  ];
}

function Turn({ job, onRetry }: { job: AskJob; onRetry: (q: string) => void }) {
  const [copied, setCopied] = useState(false);
  const isStopped = stopped().includes(job.id);
  const pending = (job.status === 'queued' || job.status === 'researching') && !isStopped;
  const copy = async () => {
    const text = `${job.answer ?? ''}\n\n${job.citations.map((c) => `- ${c.title}: ${c.url}`).join('\n')}`;
    try { await navigator.clipboard.writeText(text.trim()); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ }
  };
  const fallbackText = questionWithSources(job.question, currentArticle.value);
  return (
    <li class="turn">
      <p class="turn-q">{job.question}</p>
      {job.status !== 'answered' && (
        <p class="turn-state micro" role="status">
          <span class={`status-dot ${job.status === 'failed' || job.status === 'timeout' ? 'status-warn' : 'status-ok'}`} />
          {isStopped && pending === false && (job.status === 'queued' || job.status === 'researching')
            ? 'Stopped waiting. The task may still answer; it will appear here when you reopen RELAY.'
            : job.mode === 'api' && job.status === 'researching' ? 'Researching. Claude is searching the web; this usually takes under a minute.' : STATE_TEXT[job.status]}
        </p>
      )}
      {(job.status === 'answered' || (job.status === 'researching' && job.mode === 'api')) && job.answer && (
        <div class="turn-a">{job.answer.split(/\n{2,}/).map((p) => <p>{p}</p>)}</div>
      )}
      {job.uncertainty && <p class="notice" style={{ marginTop: '8px' }}><strong>Uncertain:</strong> {job.uncertainty}</p>}
      {job.citations.length > 0 && (
        <ol class="cites">
          {job.citations.map((c, i) => <li><a href={c.url} target="_blank" rel="noopener noreferrer">[{i + 1}] {c.title} <span class="muted">({host(c.url)})</span></a></li>)}
        </ol>
      )}
      {job.error && job.status !== 'answered' && <p class="micro muted" style={{ margin: '6px 0 0' }}>{job.error}</p>}
      <div class="turn-actions">
        {job.status === 'answered' && <button class="link-btn" onClick={copy}><IconCopy class="arrow" style={{ verticalAlign: '-4px' }} /> {copied ? 'Copied' : 'Copy'}</button>}
        {(job.status === 'failed' || job.status === 'timeout' || isStopped) && job.mode !== 'unconfigured' && <button class="link-btn" onClick={() => onRetry(job.question)}><IconRefresh class="arrow" style={{ verticalAlign: '-4px' }} /> Retry</button>}
        {pending && <button class="link-btn" onClick={() => { if (api.mode.value === 'hosted') { api.stopJob(job.id); return; } localStorage.setItem(STOPPED_KEY, JSON.stringify([...stopped(), job.id])); jobs.value = [...jobs.value]; }}><IconStop class="arrow" style={{ verticalAlign: '-4px' }} /> Stop waiting</button>}
        {job.sessionUrl && <a class="link-btn" href={job.sessionUrl} target="_blank" rel="noopener noreferrer">View task</a>}
        {(job.mode === 'unconfigured' || job.status === 'failed' || job.status === 'timeout') && <FallbackActions text={fallbackText} />}
        <span class="micro muted" style={{ marginLeft: 'auto', alignSelf: 'center' }}>{fmtTime(job.updatedAt)}{job.model ? `, ${job.model}` : ''}</span>
      </div>
    </li>
  );
}

function FallbackActions({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button class="link-btn" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { /* blocked */ } }}>
        {copied ? 'Copied with sources' : 'Copy question with sources'}
      </button>
      <a class="link-btn" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Open Claude <IconExternal class="arrow" style={{ verticalAlign: '-4px' }} /></a>
    </>
  );
}

export function Assistant() {
  const text = unsent.value;
  const setText = (t: string) => { unsent.value = t; };
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLOListElement>(null);
  const live = api.canAsk();
  const hostedMode = api.mode.value === 'hosted';
  useKeyboardInset();

  // Load history once signed in.
  useEffect(() => {
    if (!live) return;
    api.listJobs(threadId()).then((r) => { jobs.value = r.jobs.slice().reverse(); }).catch(() => {});
  }, [live]);

  // Poll only while something is pending and the page is visible.
  useEffect(() => {
    const pendingJobs = jobs.value.filter((j) => (j.status === 'queued' || j.status === 'researching') && !stopped().includes(j.id));
    busy.value = pendingJobs.length > 0;
    if (!pendingJobs.length || !live) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      for (const j of pendingJobs) {
        try {
          const { job } = await api.getJob(j.id);
          if (job.status !== j.status || job.updatedAt !== j.updatedAt) jobs.value = jobs.value.map((x) => (x.id === job.id ? job : x));
        } catch { /* transient */ }
      }
    }, hostedMode ? 1200 : 8000);
    return () => clearInterval(t);
  }, [jobs.value, live]);

  useEffect(() => {
    if (!assistantOpen.value) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeAssistant(); };
    window.addEventListener('keydown', onKey);
    setTimeout(() => input.current?.focus({ preventScroll: true }), 60);
    return () => window.removeEventListener('keydown', onKey);
  }, [assistantOpen.value]);

  useEffect(() => { threadRef.current?.lastElementChild?.scrollIntoView({ block: 'end' }); }, [jobs.value.length]);

  const send = async (q: string) => {
    const question = q.trim();
    if (!question || sending) return;
    setErr(null);
    if (!live) { setErr('The assistant needs the RELAY server. Use “Copy question with sources” to ask in Claude instead.'); return; }
    setSending(true);
    try {
      const { job } = await api.ask(question, currentArticle.value?.id ?? null, currentCategory.value, threadId());
      jobs.value = [...jobs.value.filter((j) => j.id !== job.id), job];
      setText('');
    } catch (e) {
      setErr(e instanceof api.ApiError ? e.message : 'Could not reach RELAY. Check your connection and try again.');
    } finally { setSending(false); }
  };

  const a = currentArticle.value;
  const cat = currentCategory.value;
  const ed = latest.value?.edition;
  const open = assistantOpen.value;

  return (
    <>
      <button class="orb" aria-label={busy.value ? 'Assistant, research in progress' : 'Open the assistant'} aria-expanded={open} aria-controls="assistant" data-busy={busy.value} onClick={() => (open ? closeAssistant() : openAssistant())} hidden={open}>
        <Burst />
        {jobs.value.some((j) => j.status === 'answered' && Date.parse(j.updatedAt) > Date.now() - 600_000) && <span class="orb-dot" aria-hidden="true" />}
      </button>
      <div class="scrim" data-open={open && !desk.value} onClick={closeAssistant} aria-hidden="true" />
      <aside class="assistant" id="assistant" ref={panel} data-open={open} data-dock={desk.value || undefined} aria-label="Assistant" aria-hidden={!open} {...(!open ? { inert: true } : {})}>
        <header class="assistant-head">
          <Burst class="arrow" style={{ color: 'var(--ember)', width: '22px', height: '22px' }} />
          <h2>Ask</h2>
          <button class="icon-btn" onClick={closeAssistant} aria-label="Close the assistant"><IconClose /></button>
        </header>
        <p class="assistant-context micro">
          {a ? <>Discussing <strong>{a.title}</strong></> : cat ? <>In volume <strong>{catName(cat)}</strong></> : ed ? <>Grounded in <strong>today’s edition</strong>, your saved items and the archive</> : 'No edition loaded yet'}
        </p>
        <ol class="thread" ref={threadRef} aria-live="polite" style={{ listStyle: 'none', margin: 0 }}>
          {jobs.value.length === 0 && (
            <li class="turn" style={{ borderBottom: 0 }}>
              <p class="turn-a muted">{hostedMode
                ? 'Questions go to Claude with web search, on your own plan, and come back with the sources it found. The first question asks you to allow Claude for this page.'
                : 'Questions go to a Claude Code research task that reads the original sources and answers with citations. Answers usually take a few minutes; you can close this panel meanwhile.'}</p>
            </li>
          )}
          {jobs.value.map((j) => <Turn key={j.id} job={j} onRetry={send} />)}
        </ol>
        <div style={{ padding: '0 18px' }}>
          <div class="suggestions" role="group" aria-label="Suggested questions">
            {suggestionsFor().map((s) => <button class="suggestion" onClick={() => send(s)}>{s}</button>)}
          </div>
          {err && (
            <p class="micro" role="alert" style={{ color: 'var(--ember)', margin: '0 0 8px' }}>
              {err} <span style={{ display: 'inline-flex', gap: '8px' }}><FallbackActions text={questionWithSources(text || suggestionsFor()[0]!, a)} /></span>
            </p>
          )}
        </div>
        <form class="composer" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <label for="ask-input" class="sr-only">Your question</label>
          <textarea
            id="ask-input" ref={input} rows={1} value={text} maxLength={2000} enterkeyhint="send"
            placeholder={a ? 'Ask about this article' : 'Ask RELAY'}
            onInput={(e) => { const el = e.currentTarget; setText(el.value); el.style.height = 'auto'; el.style.height = `${Math.min(140, el.scrollHeight)}px`; }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(text); } }}
          />
          <button class="btn" type="submit" disabled={sending || !text.trim()} aria-label="Send question"><IconSend /></button>
        </form>
      </aside>
    </>
  );
}
