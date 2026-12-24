import { useEffect, useState } from 'preact/hooks';
import { CATEGORIES } from '../../shared/categories.ts';
import * as api from '../app/api.ts';
import { fmtDate, fmtTime, relTime } from '../app/format.ts';
import { SyncLine, TopBar } from './Shell.tsx';
import * as hosted from '../app/hosted.ts';
import { ResearchBar } from './Research.tsx';
import { keysOpen } from './Keys.tsx';
import { openingOff, setOpening } from '../app/opening.ts';

const b64ToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

function Push() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>(supported ? Notification.permission : 'unsupported');
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (supported) navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then(setSub).catch(() => {}); }, []);

  const enable = async () => {
    setBusy(true); setMsg(null);
    try {
      const { key } = await api.pushKey();
      if (!key) { setMsg('Push is not configured on the server yet. Add the VAPID keys from the setup page.'); return; }
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== 'granted') { setMsg('Notifications are blocked. You can still check the Inbox inside RELAY. To allow them later, open iPad Settings, Notifications, RELAY.'); return; }
      const reg = await navigator.serviceWorker.ready;
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
      await api.pushSubscribe(s.toJSON());
      setSub(s); setMsg('Daily notification turned on for this device.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not turn on notifications.'); } finally { setBusy(false); }
  };
  const disable = async () => {
    if (!sub) return;
    setBusy(true);
    try { await api.pushUnsubscribe(sub.endpoint); await sub.unsubscribe(); setSub(null); setMsg('Notifications turned off for this device.'); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true);
    try { const r = await api.pushTest(); setMsg(r.sent ? `Test sent to ${r.sent} device${r.sent === 1 ? '' : 's'}.` : 'No device received the test. Turn notifications on first.'); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section class="settings-group">
      <h2>Notifications</h2>
      <dl class="kv">
        <dt>Permission</dt><dd>{perm === 'unsupported' ? (standalone() ? 'Not supported on this device' : 'Add RELAY to your Home Screen first') : perm === 'granted' ? 'Allowed' : perm === 'denied' ? 'Blocked' : 'Not asked yet'}</dd>
        <dt>This device</dt><dd>{sub ? 'Receives the daily edition' : 'Off'}</dd>
      </dl>
      <p class="micro muted">One notification a day, sent only after an edition is published successfully.</p>
      <div class="actions">
        {sub ? <button class="btn" disabled={busy} onClick={disable}>Turn off</button> : <button class="btn primary" disabled={busy || perm === 'unsupported' || api.mode.value !== 'live'} onClick={enable}>Turn on daily notification</button>}
        <button class="btn" disabled={busy || api.mode.value !== 'live'} onClick={test}>Send a test</button>
      </div>
      {msg && <p class="micro" role="status">{msg}</p>}
    </section>
  );
}

function Watchlist() {
  const [words, setWords] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { api.getWatchlist().then((r) => setWords(r.keywords)).catch(() => {}); }, []);
  const save = async (next: string[]) => {
    try { const r = await api.putWatchlist(next); setWords(r.keywords); setMsg(null); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <section class="settings-group">
      <h2>Keyword watchlist</h2>
      <p class="micro muted">Matching items are boosted in ranking and announced in the Inbox.</p>
      <div class="filters" style={{ flexWrap: 'wrap' }}>
        {words.map((w) => <button class="chip" aria-pressed="true" aria-label={`Remove ${w}`} onClick={() => save(words.filter((x) => x !== w))}>{w} ×</button>)}
      </div>
      <form style={{ display: 'flex', gap: '8px' }} onSubmit={(e) => { e.preventDefault(); const w = draft.trim().toLowerCase(); if (w && !words.includes(w)) void save([...words, w]); setDraft(''); }}>
        <label for="kw" class="sr-only">Add keyword</label>
        <input id="kw" class="input" value={draft} maxLength={40} placeholder="Add a keyword" onInput={(e) => setDraft(e.currentTarget.value)} disabled={api.mode.value !== 'live'} />
        <button class="btn" disabled={!draft.trim() || api.mode.value !== 'live'}>Add</button>
      </form>
      {msg && <p class="micro" role="alert">{msg}</p>}
    </section>
  );
}

function Profile() {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { api.getProfile().then((r) => setText(r.profile)).catch(() => {}); }, []);
  return (
    <section class="settings-group">
      <h2>Your profile</h2>
      <p class="micro muted">The research task and the assistant use this to explain why each item matters to you and whether it fits your hardware.</p>
      <form onSubmit={async (e) => { e.preventDefault(); try { await api.putProfile(text); setMsg('Profile saved. It applies from the next research run.'); } catch (x) { setMsg((x as Error).message); } }}>
        <label for="profile" class="sr-only">Profile</label>
        <textarea id="profile" class="input" rows={5} maxLength={1500} value={text} onInput={(e) => setText(e.currentTarget.value)} style={{ resize: 'vertical', lineHeight: 1.45 }} />
        <div class="actions"><button class="btn primary">Save profile</button></div>
      </form>
      {msg && <p class="micro" role="status">{msg}</p>}
    </section>
  );
}

function SourcesAdmin() {
  const [rows, setRows] = useState<api.SourceRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', homepage: '', feedUrl: '', category: 'radar' });
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => api.getSources().then((r) => setRows(r.sources)).catch((e) => setMsg(e.message));
  useEffect(() => { void load(); }, []);
  const add = async (e: Event) => {
    e.preventDefault();
    try {
      await api.addSource({ name: form.name, homepage: form.homepage, feedUrl: form.feedUrl, categories: [form.category], kind: 'blog', reliability: 'secondary' });
      setForm({ name: '', homepage: '', feedUrl: '', category: 'radar' }); setMsg('Source added. It is checked on the next collection.'); void load();
    } catch (x) { setMsg((x as Error).message); }
  };
  return (
    <section class="settings-group">
      <h2>Sources</h2>
      <p class="micro muted">{rows ? `${rows.length} sources, ${rows.filter((r) => r.enabled).length} enabled.` : 'Loading…'}</p>
      <button class="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide sources' : 'Manage sources'}</button>
      {open && rows && (
        <>
          <ul class="rows" style={{ marginTop: '10px' }}>
            {rows.map((s) => (
              <li class="toggle-row">
                <span style={{ minWidth: 0 }}>
                  <span style={{ fontWeight: 600, fontSize: 'var(--t-small)' }}>{s.name}</span><br />
                  <span class="micro muted">{s.fetch === 'routine' ? 'Read by the research task' : s.last_status === 'error' ? `Failing: ${s.last_error ?? 'error'}` : s.last_ok_at ? `OK ${relTime(s.last_ok_at)}` : 'Not checked yet'}{s.custom ? ', added by you' : ''}</span>
                </span>
                <button class="switch" role="switch" aria-checked={!!s.enabled} aria-label={`${s.name} enabled`} onClick={async () => { await api.patchSource(s.id, !s.enabled); void load(); }} />
              </li>
            ))}
          </ul>
          <form onSubmit={add} style={{ marginTop: '18px' }}>
            <h3 class="micro muted" style={{ margin: '0 0 8px' }}>Add an RSS or Atom feed</h3>
            <div class="field"><label for="sn">Name</label><input id="sn" class="input" required maxLength={80} value={form.name} onInput={(e) => setForm({ ...form, name: e.currentTarget.value })} /></div>
            <div class="field"><label for="sh">Homepage</label><input id="sh" class="input" type="url" required value={form.homepage} onInput={(e) => setForm({ ...form, homepage: e.currentTarget.value })} /></div>
            <div class="field"><label for="sf">Feed address (https)</label><input id="sf" class="input" type="url" required value={form.feedUrl} onInput={(e) => setForm({ ...form, feedUrl: e.currentTarget.value })} /></div>
            <div class="field"><label for="sc">Volume</label>
              <select id="sc" class="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.currentTarget.value })}>
                {CATEGORIES.map((c) => <option value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <button class="btn primary">Add source</button>
          </form>
        </>
      )}
      {msg && <p class="micro" role="status">{msg}</p>}
    </section>
  );
}

/** Settings when RELAY runs as a claude.ai artifact (no Worker). */
const FIRECRAWL_TEXT = {
  unknown: 'Connecting…',
  ready: 'Your FireCrawl connector. RELAY may only open pages (firecrawl_scrape), only links the search returned, and only during an update you start. Claude asks you to allow it the first time.',
  unavailable: 'Not available in this view. Updates still run with web search; sources are checked by search only.',
  'not-connected': 'Not connected or not allowed. Connect FireCrawl in Claude’s connector settings and allow it for RELAY. Until then, sources are checked by search only.',
} as const;

function OpeningSetting() {
  const on = !openingOff.value;
  const choose = (v: boolean) => { setOpening(v); if (api.mode.value === 'hosted') void hosted.setPrefs({ opening: v }); };
  return (
    <section class="settings-group">
      <h2>Opening animation</h2>
      <p class="micro muted">A quick shot for each volume, then RELAY, once each time you open the app. Tap or click anywhere to skip. It never plays when your device asks for reduced motion.</p>
      <span class="filters" role="group" aria-label="Opening animation">
        <button class="chip" aria-pressed={on} onClick={() => choose(true)}>On</button>
        <button class="chip" aria-pressed={!on} onClick={() => choose(false)}>Off</button>
      </span>
    </section>
  );
}

const DESKTOP_TEXT = {
  window: 'You are in RELAY’s own window.',
  installed: 'RELAY is installed on this computer.',
  available: 'Install RELAY as an app with its own window and icon. It uses the same stories and saved items.',
  unavailable: 'To install RELAY as an app with its own window, open it in the Claude desktop app and choose “Install as app” from its menu. In a browser, the same link works as it is.',
} as const;

function DesktopApp() {
  const st = hosted.desktopApp.value;
  return (
    <section class="settings-group">
      <h2>On your PC</h2>
      <p class="micro muted">{DESKTOP_TEXT[st]}</p>
      <div class="actions">
        {(st === 'available' || st === 'installed') && <button class="btn primary" onClick={() => void hosted.installDesktop()}>{st === 'installed' ? 'Open the app' : 'Install as app'}</button>}
        <button class="btn" onClick={() => { keysOpen.value = true; }}>Keyboard shortcuts</button>
      </div>
    </section>
  );
}

function HostedSettings() {
  const run = hosted.lastRun.value;
  const [budget, setBudget] = useState(hosted.pageBudget());
  const st = hosted.storageSummary();
  const eds = hosted.editionList();
  return (
    <>
      <TopBar title="Settings" back="#/today" />
      <div class="settings-cols">
      <section class="settings-group">
        <h2>AI connection</h2>
        <dl class="kv">
          <dt>Where RELAY runs</dt><dd>Inside claude.ai, as your private artifact. Only you (and editors you invite) can read its data.</dd>
          <dt>Updates and questions</dt><dd>{hosted.canAskClaude() ? 'Claude, from this page, on your existing plan. Each update or question counts toward your usual Claude usage limits. No API key, no extra cost.' : 'Claude is not available in this view.'}</dd>
          <dt>Update model</dt><dd>{hosted.UPDATE_MODEL} at {hosted.UPDATE_EFFORT} effort, with live web search.{run?.model ? ` Last update ran ${run.model}.` : ''} If Claude runs another model, the issue says so.</dd>
          <dt>Assistant model</dt><dd>{hosted.ASK_MODEL} requested. Any other model is named on the answer.</dd>
          <dt>Streaming API</dt><dd>Disabled until you authorise API spending</dd>
        </dl>
      </section>
      <section class="settings-group">
        <h2>Updates</h2>
        <dl class="kv">
          <dt>How it runs</dt><dd>Tap “Update now”. Claude searches the fourteen volumes live, two passes at a time, over the last {hosted.WINDOW_DAYS} days, and saves after each pass. Volumes that failed last time go first, and a pass that drops is tried again. Claude then looks for official sources for stories that only have second-hand ones. Last, FireCrawl opens the most important source pages and Claude checks each claim against its page.</dd>
          <dt>FireCrawl</dt><dd>{FIRECRAWL_TEXT[hosted.firecrawl.value]}</dd>
          <dt>Pages per update</dt>
          <dd>
            <span class="filters" role="group" aria-label="FireCrawl pages per update">
              {hosted.PAGE_BUDGETS.map((n) => <button class="chip" aria-pressed={budget === n} onClick={() => void hosted.setPrefs({ pageBudget: n }).then(() => setBudget(n))}>{n === 0 ? 'Off' : n}</button>)}
            </span>
            <span class="micro muted">Each page normally uses one FireCrawl credit from your FireCrawl plan.</span>
          </dd>
          <dt>Last update</dt><dd>{run ? `${run.status}${run.finishedAt ? `, ${fmtDate(run.finishedAt)} ${fmtTime(run.finishedAt)}` : `, started ${relTime(run.startedAt)}`}. ${run.note}` : 'Never'}</dd>
        </dl>
        <ResearchBar always />
      </section>
      <DesktopApp />
      <Profile />
      <Watchlist />
      <OpeningSetting />
      <section class="settings-group">
        <h2>Storage and sync</h2>
        <dl class="kv">
          <dt>Stored</dt><dd>{st.editions} edition{st.editions === 1 ? '' : 's'}, {st.items} items, in the artifact’s database</dd>
          <dt>Editions</dt><dd>{eds.map((e) => `${e.date} (${e.origin === 'seed' ? 'seed' : e.status})`).join(', ') || 'None'}</dd>
          <dt>Sync</dt><dd>Read, saved and read-later marks sync across your devices when you open this artifact on each.</dd>
        </dl>
      </section>
      <section class="settings-group">
        <h2>Not available in this version</h2>
        <p class="micro muted">Daily push notifications, offline reading and Home Screen install need the Cloudflare version (docs/ACTIVATION.md). Here, open the artifact link from a browser or the Claude app.</p>
      </section>
      </div>
      <p class="micro muted" style={{ marginTop: '28px' }}>Fonts: Archivo, Big Shoulders Display and JetBrains Mono under the SIL Open Font License (<a href="licenses/Archivo-OFL.txt" target="_blank" rel="noopener">licences</a>).</p>
    </>
  );
}

export function Settings() {
  if (api.mode.value === 'hosted') return <HostedSettings />;
  return <WorkerSettings />;
}

function WorkerSettings() {
  const [s, setS] = useState<Record<string, any> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [collecting, setCollecting] = useState<string | null>(null);
  const live = api.mode.value === 'live';
  useEffect(() => { if (live) api.getStatus().then(setS).catch((e) => setErr(e.message)); }, [live]);
  const ios = /iPad|iPhone|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;

  return (
    <>
      <TopBar title="Settings" back="#/today" />
      {!live && <p class="banner"><strong>{api.mode.value === 'preview' ? 'Preview.' : 'Offline.'}</strong> Server status appears once RELAY is connected and you are signed in.</p>}
      {err && <p class="banner"><strong>Could not load status.</strong> {err}</p>}

      <div class="settings-cols">
      <section class="settings-group">
        <h2>AI connection</h2>
        <dl class="kv">
          <dt>Daily research</dt><dd>{s ? (s.ai.dailyResearch === 'token-configured' ? 'Ingestion token set. Results arrive from the scheduled task.' : 'Not connected') : '—'}</dd>
          <dt>Assistant questions</dt><dd>{s ? (s.ai.questions === 'routine' ? 'Connected to the API-triggered task' : 'Not connected. Questions fall back to “Copy question with sources”.') : '—'}</dd>
          <dt>Model</dt><dd>{s ? `${s.ai.model}. Set in each task’s model selector.` : '—'}</dd>
          <dt>Streaming API</dt><dd>{s ? (s.ai.apiStreaming === 'enabled' ? 'Enabled' : 'Disabled until you authorise API spending') : '—'}</dd>
        </dl>
      </section>

      <section class="settings-group">
        <h2>Research schedule</h2>
        <dl class="kv">
          <dt>Daily run</dt><dd>08:00 Asia/Kolkata (02:30 UTC)</dd>
          <dt>Last successful run</dt><dd>{s?.lastSuccessfulRun ? `${fmtDate(s.lastSuccessfulRun.finished_at)}, ${fmtTime(s.lastSuccessfulRun.finished_at)} (${s.lastSuccessfulRun.kind === 'routine' ? 'research task' : s.lastSuccessfulRun.kind === 'feed' ? 'feed collector' : 'seed'})` : 'None yet'}</dd>
          <dt>Last research task</dt><dd>{s?.lastRoutineRun ? `${s.lastRoutineRun.status}, ${relTime(s.lastRoutineRun.started_at)}` : 'Never'}</dd>
          <dt>Last feed collection</dt><dd>{s?.lastFeedRun ? `${s.lastFeedRun.status}, ${relTime(s.lastFeedRun.started_at)}` : 'Never'}</dd>
        </dl>
        <div class="actions">
          <button class="btn" disabled={!live || collecting === '…'} onClick={async () => { setCollecting('…'); try { const r = await api.runCollector(); setCollecting(`Checked ${r.processed} feeds.`); } catch (e) { setCollecting((e as Error).message); } }}>Collect feeds now</button>
        </div>
        {collecting && collecting !== '…' && <p class="micro" role="status">{collecting}</p>}
      </section>

      <section class="settings-group">
        <h2>Failed sources</h2>
        {!s ? <p class="micro muted">—</p> : s.failedSources.length === 0 ? <p class="micro muted">No failures on the last check.</p> : (
          <dl class="kv">{s.failedSources.map((f: any) => <><dt>{f.name}</dt><dd>{f.last_error ?? 'Error'}{f.fail_count > 1 ? `, ${f.fail_count} times in a row` : ''}</dd></>)}</dl>
        )}
      </section>

      <Push />
      {live && <Profile />}
      {live && <Watchlist />}
      <OpeningSetting />
      {live && <SourcesAdmin />}

      <section class="settings-group">
        <h2>Storage and sync</h2>
        <dl class="kv">
          <dt>Server database</dt><dd>{s ? `${s.storage.items} items, ${s.storage.editions} editions${s.storage.dbBytes ? `, ${(s.storage.dbBytes / 1e6).toFixed(1)} MB` : ''}` : '—'}</dd>
          <dt>Offline copy</dt><dd>{localStorage.getItem('relay:last-download') ? `Downloaded ${relTime(localStorage.getItem('relay:last-download'))}` : 'Not downloaded yet'}</dd>
          <dt>Waiting to sync</dt><dd>{api.pendingSync.value} change{api.pendingSync.value === 1 ? '' : 's'}</dd>
        </dl>
        <SyncLine />
      </section>

      <section class="settings-group">
        <h2>Install on your Home Screen</h2>
        {standalone() ? <p class="micro muted">RELAY is installed and running from your Home Screen.</p> : (
          <ol class="steps">
            <li>Open RELAY in Safari{ios ? '' : ' on your iPad or iPhone'}.</li>
            <li>Tap the Share button, then Add to Home Screen.</li>
            <li>Open RELAY from the new icon, sign in, then turn on the daily notification above.</li>
          </ol>
        )}
      </section>

      {live && (
        <section class="settings-group">
          <h2>Account</h2>
          <button class="btn" onClick={() => void api.logout()}>Sign out</button>
        </section>
      )}
      </div>
      <p class="micro muted" style={{ marginTop: '28px' }}>Fonts: Archivo, Big Shoulders Display and JetBrains Mono under the SIL Open Font License (<a href="licenses/Archivo-OFL.txt" target="_blank" rel="noopener">licences</a>).</p>
    </>
  );
}
