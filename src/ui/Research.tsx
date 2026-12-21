import * as api from '../app/api.ts';
import * as hosted from '../app/hosted.ts';
import { istDate } from '../../shared/feeds.ts';
import { latest } from '../app/store.ts';
import { relTime } from '../app/format.ts';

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
      <div class="banner research-bar" role="status" aria-live="polite">
        <strong>Updating today’s issue.</strong> Step {Math.min(p.done + 1, p.total)} of {p.total}{p.current ? `: ${p.current}` : ''}. Keep this page open with the screen on; it takes several minutes, and a dropped call is retried.
        <span class="research-meter" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
      </div>
    );
  }
  const failed = needed ? [] : hosted.failedToday();
  if (!needed && !always && failed.length === 0) return null;
  const canRun = hosted.canAskClaude();
  return (
    <div class="banner research-bar">
      {needed
        ? <><strong>{ed?.origin === 'seed' ? 'This is the hand-checked sample issue, not today’s news.' : 'Today’s issue has not been updated yet.'}</strong> Update now: Claude ({hosted.UPDATE_MODEL}, {hosted.UPDATE_EFFORT} effort) searches all fourteen volumes live over the last {hosted.WINDOW_DAYS} days, then {hosted.pageBudget() > 0 ? `FireCrawl opens up to ${hosted.pageBudget()} source pages to check the claims` : 'sources are checked by search only (FireCrawl is off)'}. It runs on your existing plan.</>
        : failed.length > 0
          ? <><strong>{failed.length} {failed.length === 1 ? 'volume' : 'volumes'} could not be scanned in the last update.</strong> The connection to Claude dropped. Retry failed volumes searches only those, one at a time; keep the screen on until it finishes.</>
          : <><strong>Today’s issue is up to date as of the last update.</strong> Update again to add anything published since.</>}
      {run && !run.finishedAt && run.status === 'running' && !p.running && <> A previous run stopped when the page closed {relTime(run.startedAt)}.</>}
      {run?.finishedAt && <> Last run {relTime(run.finishedAt)}: {run.note}</>}
      <span class="research-actions">
        {failed.length > 0 && <button class="btn primary" disabled={!canRun} onClick={() => void hosted.compileToday({ only: failed })}>Retry failed volumes</button>}
        <button class={`btn ${failed.length > 0 ? '' : 'primary'}`} disabled={!canRun} onClick={() => void hosted.compileToday()}>{needed ? 'Update now' : 'Update again'}</button>
        {!canRun && <span class="micro">Claude is not available in this view.</span>}
      </span>
      {p.log.length > 0 && <ul class="micro research-log">{p.log.map((l) => <li>{l}</li>)}</ul>}
    </div>
  );
}
