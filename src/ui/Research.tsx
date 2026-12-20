import * as api from '../app/api.ts';
import * as hosted from '../app/hosted.ts';
import { istDate } from '../../shared/feeds.ts';
import { latest } from '../app/store.ts';
import { relTime } from '../app/format.ts';

/** Hosted mode only: compile today's issue from the page, with live progress. */
export function ResearchBar({ always = false }: { always?: boolean }) {
  if (api.mode.value !== 'hosted') return null;
  const p = hosted.research.value;
  const ed = latest.value?.edition;
  const run = hosted.lastRun.value;
  const today = istDate();
  const needed = !ed || ed.date !== today || ed.origin !== 'research';
  if (p.running) {
    const pct = Math.round((p.done / Math.max(1, p.total)) * 100);
    return (
      <div class="banner research-bar" role="status" aria-live="polite">
        <strong>Compiling today’s issue.</strong> {p.done} of {p.total} volume pairs done{p.current ? `; searching ${p.current}` : ''}. Keep this page open; it takes a few minutes.
        <span class="research-meter" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
      </div>
    );
  }
  if (!needed && !always) return null;
  const canRun = hosted.canAskClaude();
  return (
    <div class="banner research-bar">
      {needed
        ? <><strong>{ed?.origin === 'seed' ? 'This is the hand-checked seed edition.' : 'Today’s issue is not compiled yet.'}</strong> RELAY can research all fourteen volumes now with Claude and web search, on your existing plan. Every link is checked against what the search returned.</>
        : <><strong>Today’s issue is compiled.</strong> Run again to add anything published since.</>}
      {run && !run.finishedAt && run.status === 'running' && !p.running && <> A previous run stopped when the page closed {relTime(run.startedAt)}.</>}
      {run?.finishedAt && <> Last run {relTime(run.finishedAt)}: {run.note}</>}
      <span class="research-actions">
        <button class="btn primary" disabled={!canRun} onClick={() => void hosted.compileToday()}>{needed ? 'Compile today’s issue' : 'Research again'}</button>
        {!canRun && <span class="micro">Claude is not available in this view.</span>}
      </span>
      {p.log.length > 0 && <ul class="micro research-log">{p.log.map((l) => <li>{l}</li>)}</ul>}
    </div>
  );
}
