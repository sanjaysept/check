import './app/storage-shim.ts';
import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { gsap } from 'gsap';
import './styles/app.css';
import * as api from './app/api.ts';
import * as hosted from './app/hosted.ts';
import { go, here, route } from './app/router.ts';
import { assistantOpen } from './app/layout.ts';
import { currentArticle, previousVisit, refreshAll } from './app/store.ts';
import { Shell, TopBar } from './ui/Shell.tsx';
import { Cover } from './ui/Cover.tsx';
import { ArticlePage } from './ui/Article.tsx';
import { CategoryPage, TopicsIndex } from './ui/Topics.tsx';
import { Archive, EditionView, Inbox, Login, Recap, Saved, Search, Since, Unconfigured } from './ui/Views.tsx';
import { Settings } from './ui/Settings.tsx';
import { Assistant, openAssistant, unsent } from './ui/Assistant.tsx';
import { Opening } from './ui/Opening.tsx';
import { claimOpening, holdContent } from './app/opening.ts';

gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.config({ ignoreMobileResize: true });

function Page() {
  const r = route.value;
  useEffect(() => { if (r.name !== 'article') currentArticle.value = null; }, [r.name]);
  switch (r.name) {
    case 'topics': return <TopicsIndex />;
    case 'category': return <CategoryPage id={r.params.id!} />;
    case 'saved': return <Saved />;
    case 'article': return <><TopBar title="Article" back="#/today" /><ArticlePage id={r.params.id!} /></>;
    case 'search': return <Search />;
    case 'settings': return <Settings />;
    case 'recap': return <Recap />;
    case 'since': return <Since />;
    case 'archive': return <Archive />;
    case 'edition': return <EditionView date={r.params.date!} />;
    case 'inbox': return <Inbox />;
    default: return <Cover />;
  }
}

function App() {
  const m = api.mode.value;
  useEffect(() => {
    if (route.value.params.thread !== undefined && route.value.name === 'today' && location.hash.startsWith('#/ask')) openAssistant();
  }, []);
  // The opening stays at the same place in the tree while the app loads beneath it.
  // While its shots play the pages wait, so nothing else competes for frames.
  const body = m === 'loading' || holdContent.value ? <div class="theme-today" style={{ minHeight: '100dvh' }} aria-busy="true" />
    : m === 'signed-out' ? <Login />
    : m === 'unconfigured' ? <Unconfigured />
    : <><Shell><Page /></Shell><Assistant /></>;
  return <>{body}<Opening /></>;
}

async function start() {
  const root = document.getElementById('app')!;
  claimOpening();
  render(<App />, root);
  await api.boot();
  if (api.mode.value === 'live' || api.mode.value === 'preview' || api.mode.value === 'offline' || api.mode.value === 'hosted') {
    const v = await api.visit().catch(() => ({ previous: null }));
    previousVisit.value = v.previous;
    localStorage.setItem('relay:last-visit', new Date().toISOString());
    await refreshAll();
  }
  window.addEventListener('online', () => { api.online.value = true; void api.flushQueue(); void refreshAll(); });
  window.addEventListener('offline', () => { api.online.value = false; });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && api.mode.value === 'live') void refreshAll();
    if (!document.hidden && api.mode.value === 'hosted' && !hosted.research.value.running) void hosted.reload().then(refreshAll);
  });
  if (api.mode.value === 'hosted') {
    // A new version of the artifact reloads open pages: come back to the same page and unsent question.
    const hot = (window as unknown as { claude?: { hot?: { snapshot?(f: () => unknown): void; ready?(f: (d: { at?: string; unsent?: string; asking?: boolean } | null) => void): void } } }).claude?.hot;
    hot?.snapshot?.(() => ({ at: here(), unsent: unsent.value, asking: assistantOpen.value }));
    hot?.ready?.((d) => {
      if (d?.at?.startsWith('#/')) go(d.at);
      if (d?.unsent && !unsent.value) unsent.value = d.unsent;
      if (d?.asking) assistantOpen.value = true;
    });
    // Research saves progress as it goes: refresh the views when stored data changes.
    let t: ReturnType<typeof setTimeout> | undefined;
    hosted.dataVersion.subscribe(() => { clearTimeout(t); t = setTimeout(() => void refreshAll(), 400); });
  }
  if ('serviceWorker' in navigator && import.meta.env.PROD && !hosted.inHostFrame()) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* offline reading unavailable */ });
  }
}
void start();
