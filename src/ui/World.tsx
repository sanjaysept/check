import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { DOMAINS } from '../app/domains.ts';
import { reducedMotion } from '../app/store.ts';
import { openingActive } from '../app/opening.ts';
import { openAssistant } from './Assistant.tsx';
import { canWebGL, GlobeFallback } from './Visuals.tsx';
import { IconPause, IconPlay } from './icons.tsx';
import type { WorldHandle } from '../three/world.ts';

/** Seconds a domain holds between cuts; the Earth gets longer, as the place to come back to. */
const HOLD = 2.3;
const HOLD_WORLD = 3.6;

/**
 * The cover's stage: the Earth, cutting through nine other domains. `tour` cuts by itself,
 * `hold` stays on the domain the owner picked, `paused` freezes the picture.
 */
export function WorldStage({ sources, failing, onExplore, children }: { sources: number; failing: number; onExplore: () => void; children: ComponentChildren }) {
  const still = reducedMotion.value;
  const [at, setAt] = useState(0);
  const [mode, setMode] = useState<'tour' | 'hold' | 'paused'>(still ? 'hold' : 'tour');
  const [seen, setSeen] = useState(true);
  const [fallback, setFallback] = useState(false);
  const [live, setLive] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<WorldHandle | null>(null);
  const domain = DOMAINS[at]!;

  const cut = (i: number) => { setAt(i); world.current?.go(i); };
  const pick = (i: number) => { setMode('hold'); world.current?.run(true); cut(i); };
  // On the Earth a tap opens the sources; anywhere else it cuts to the next domain.
  const tap = () => { if (at === 0) onExplore(); else pick((at + 1) % DOMAINS.length); };
  const tapRef = useRef(tap);
  tapRef.current = tap;

  // WebGL starts only once the opening has gone, so it never costs the opening frames.
  const waiting = openingActive.value;
  useEffect(() => {
    if (waiting) return;
    if (!canWebGL()) { setFallback(true); return; }
    let cancelled = false;
    import('../three/world.ts').then(({ mountWorld }) => {
      if (cancelled || !canvas.current) return;
      const el = canvas.current;
      world.current = mountWorld(el, { reducedMotion: still, sources, start: at, onTap: () => tapRef.current() });
      if (mode === 'paused') world.current.run(false);
      el.dataset.ready = '1';
      setLive(true);
      el.addEventListener('webglcontextlost', () => setFallback(true), { once: true });
    }).catch(() => setFallback(true));
    return () => { cancelled = true; world.current?.dispose(); world.current = null; };
  }, [still, waiting]);

  // The tour stops while the stage is off screen or the app is in the background.
  useEffect(() => {
    let inView = true;
    const set = () => setSeen(inView && !document.hidden);
    const io = new IntersectionObserver(([e]) => { inView = !!e?.isIntersecting; set(); }, { threshold: 0.2 });
    if (stage.current) io.observe(stage.current);
    document.addEventListener('visibilitychange', set);
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', set); };
  }, []);
  const touring = mode === 'tour' && seen && live && !fallback;
  const hold = at === 0 ? HOLD_WORLD : HOLD;
  useEffect(() => {
    if (!touring) return;
    const t = setTimeout(() => cut((at + 1) % DOMAINS.length), hold * 1000);
    return () => clearTimeout(t);
  }, [touring, at]);

  const playing = mode === 'tour';
  const toggle = () => { setMode(playing ? 'paused' : 'tour'); world.current?.run(!playing); };

  return (
    <div class="world" ref={stage} data-noswipe data-domain={domain.id} data-mode={mode}>
      <div class="globe-wrap">
        {fallback ? <GlobeFallback /> : <canvas ref={canvas} style={{ touchAction: 'pan-y' }} aria-hidden="true" />}
        {fallback && <button class="globe-btn" onClick={onExplore} aria-label={`Explore ${sources} research sources`} />}
      </div>
      {children}
      <div class="world-foot">
        <div class="world-card">
          <p class="world-name" key={domain.id}>{domain.name}</p>
          <p class="world-line">{domain.line}</p>
        </div>
        <div class="world-actions">
          {!still && !fallback && (
            <button class="btn world-play" onClick={toggle} aria-label={playing ? 'Pause the globe' : 'Play the globe'}>{playing ? <IconPause /> : <IconPlay />}</button>
          )}
          <button class="btn" onClick={onExplore}>{sources} sources{failing ? `, ${failing} failing` : ''}</button>
          <button class="btn accent" onClick={() => openAssistant(domain.question)}>Ask about {domain.ask}</button>
        </div>
      </div>
      <div class="world-rail" role="group" aria-label="Domains">
        {DOMAINS.map((d, i) => (
          <button class="world-stop" aria-pressed={i === at} onClick={() => pick(i)}>
            {d.name}
            {i === at && <span class="world-time" key={`${i}${touring}`} data-run={touring || undefined} style={{ animationDuration: `${hold}s` }} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}
