import { useEffect, useState } from 'preact/hooks';
import { CATEGORIES } from '../../shared/categories.ts';
import * as api from '../app/api.ts';
import * as hosted from '../app/hosted.ts';
import { istDate } from '../../shared/feeds.ts';
import { latest } from '../app/store.ts';
import { relTime } from '../app/format.ts';

const STEP_TEXT: Record<hosted.VolumeStep, string> = {
  waiting: 'Waiting', searching: 'Searching', retrying: 'Trying again', done: 'Done', failed: 'Not reached',
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the running update is doing to this volume, or null when it is not part of one. */
export function volumeStep(id: string): { step: hosted.VolumeStep; text: string } | null {
  const p = hosted.research.value;
  const step = p.running ? p.volumes[id] : undefined;
  return step ? { step, text: STEP_TEXT[step] } : null;
}

/** Fourteen live cells, one per volume; each opens its volume. */
function Board() {
  const p = hosted.research.value;
  return (
    <ul class="board" aria-label="Volumes in this update">
      {CATEGORIES.filter((c) => p.volumes[c.id]).map((c) => {
        const step = p.volumes[c.id]!;
        return (
          <li>
            <a class="board-cell" data-step={step} href={`#/topics/${c.id}`}>
              <span class="board-name">{c.short}</span>
              <span class="board-step">{STEP_TEXT[step]}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function Elapsed({ since }: { since: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.round((Date.now() - Date.parse(since)) / 1000));
  return <span class="micro muted">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

/** Hosted mode only: update today's issue from the page, with live progress. */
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
      <div class="banner research-bar">
        <p class="research-head"><strong>Updating today’s issue</strong>{p.startedAt && <Elapsed since={p.startedAt} />}</p>
        <p class="research-now" role="status" aria-live="polite">{p.current.charAt(0).toUpperCase() + p.current.slice(1)}{p.found && p.done < CATEGORIES.length ? `. ${plural(p.found, 'lead')} so far` : ''}.</p>
        <span class="research-meter" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
        <Board />
        <p class="micro muted">Keep RELAY open. If the screen turns off, the update picks up where it was when you come back.</p>
      </div>
    );
  }
  const failed = needed ? [] : hosted.failedToday();
  if (!needed && !always && failed.length === 0) return null;
  const canRun = hosted.canAskClaude();
  const late = needed ? hosted.failedLatest().length : 0;
  const cutOff = run && !run.finishedAt && run.status === 'running';
  return (
    <div class="banner research-bar">
      <p><strong>{ed?.origin === 'seed' ? 'This is the hand-checked sample issue, not today’s news.'
        : needed ? 'Today’s issue has not been updated yet.'
        : failed.length ? `${plural(failed.length, 'volume')} still to scan.`
        : 'Today’s issue is up to date as of the last update.'}</strong>{' '}
        {needed
          ? <>Update now searches all fourteen volumes over the last {hosted.WINDOW_DAYS} days{late ? `, starting with the ${late} that failed last time` : ''}, finds official sources for unverified stories{hosted.pageBudget() > 0 ? ` and opens up to ${hosted.pageBudget()} pages with FireCrawl` : ''}.</>
          : failed.length ? <>{cutOff ? 'The last update stopped when the page closed. ' : ''}Update now scans only what is missing, then looks again for official sources.</>
          : <>Update again to add anything published since.</>}
      </p>
      <span class="research-actions">
        <button class="btn primary" disabled={!canRun} onClick={() => void hosted.updateNow()}>{needed || failed.length ? 'Update now' : 'Update again'}</button>
        {failed.length > 0 && <button class="btn" disabled={!canRun} onClick={() => void hosted.compileToday()}>Update every volume</button>}
        {!canRun && <span class="micro">Claude is not available in this view.</span>}
      </span>
      {(run?.finishedAt || p.log.length > 0) && (
        <details class="research-details micro">
          <summary>Last update{run?.finishedAt ? `, ${relTime(run.finishedAt)}` : ''}</summary>
          {run?.finishedAt && <p>{run.note}{run.model ? ` Model: ${run.model}.` : ''}</p>}
          {p.log.length > 0 && <ul class="research-log">{p.log.map((l) => <li>{l}</li>)}</ul>}
        </details>
      )}
    </div>
  );
}

/** On a volume's page: scan this one volume now. */
export function VolumeScan({ id }: { id: string }) {
  if (api.mode.value !== 'hosted') return null;
  const p = hosted.research.value;
  const mine = volumeStep(id);
  const busy = mine && mine.step !== 'done' && mine.step !== 'failed';
  return (
    <button class="btn accent" disabled={p.running || !hosted.canAskClaude()} onClick={() => void hosted.compileToday({ only: [id] })}>
      {busy ? `${mine.text}…` : p.running ? 'Update running' : 'Scan this volume now'}
    </button>
  );
}
