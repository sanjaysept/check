import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { gsap } from 'gsap';
import './styles/app.css';
import * as api from './app/api.ts';
import { route } from './app/router.ts';
import { currentArticle, previousVisit, refreshAll } from './app/store.ts';
import { Shell, TopBar } from './ui/Shell.tsx';
import { Cover } from './ui/Cover.tsx';
import { ArticlePage } from './ui/Article.tsx';
import { CategoryPage, TopicsIndex } from './ui/Topics.tsx';
import { Archive, EditionView, Inbox, Login, Recap, Saved, Search, Since, Unconfigured } from './ui/Views.tsx';
import { Settings } from './ui/Settings.tsx';
import { Assistant, openAssistant } from './ui/Assistant.tsx';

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
  if (m === 'loading') return <div class="theme-today" style={{ minHeight: '100dvh' }} aria-busy="true" />;
  if (m === 'signed-out') return <Login />;
  if (m === 'unconfigured') return <Unconfigured />;
  return (
    <>
      <Shell><Page /></Shell>
      <Assistant />
    </>
  );
}

async function start() {
  const root = document.getElementById('app')!;
  render(<App />, root);
  await api.boot();
  if (api.mode.value === 'live' || api.mode.value === 'preview' || api.mode.value === 'offline') {
    const v = await api.visit().catch(() => ({ previous: null }));
    previousVisit.value = v.previous;
    localStorage.setItem('relay:last-visit', new Date().toISOString());
    await refreshAll();
  }
  window.addEventListener('online', () => { api.online.value = true; void api.flushQueue(); void refreshAll(); });
  window.addEventListener('offline', () => { api.online.value = false; });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && api.mode.value === 'live') void refreshAll();
  });
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* offline reading unavailable */ });
  }
}
void start();
