import { useEffect, useRef, useState } from 'preact/hooks';
import { reducedMotion } from '../app/store.ts';
import { openingActive } from '../app/opening.ts';

let glOk: boolean | null = null;
function canWebGL(): boolean {
  if (glOk === null) {
    try { glOk = !!document.createElement('canvas').getContext('webgl2'); } catch { glOk = false; }
  }
  return glOk;
}

/** Static SVG globe used when WebGL is unavailable or the context is lost. */
function GlobeFallback() {
  const lats = [-60, -30, 0, 30, 60];
  return (
    <svg viewBox="-110 -110 220 220" class="globe-fallback" aria-hidden="true">
      <g fill="none" stroke="#e46a43" stroke-width="1.2">
        <circle r="100" />
        {lats.map((l) => <ellipse rx={100 * Math.cos((l * Math.PI) / 180)} ry={12 * Math.cos((l * Math.PI) / 180)} cy={-100 * Math.sin((l * Math.PI) / 180)} />)}
        {[0, 30, 60, 90, 120, 150].map((a) => <ellipse rx={Math.abs(100 * Math.cos((a * Math.PI) / 180))} ry="100" />)}
      </g>
      <g fill="none" stroke="#f1efe9" stroke-opacity=".35" stroke-dasharray="6 4"><ellipse rx="128" ry="40" transform="rotate(-18)" /></g>
    </svg>
  );
}

export function Globe({ nodes, failing, onTap, label }: { nodes: string[]; failing: string[]; onTap: () => void; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const handle = useRef<{ dispose(): void; setNodes(ids: string[], f: Set<string>): void } | null>(null);
  const [fallback, setFallback] = useState(false);
  const tapRef = useRef(onTap);
  tapRef.current = onTap;

  // WebGL starts only once the opening has gone, so it never costs the opening frames.
  const waiting = openingActive.value;
  useEffect(() => {
    if (waiting) return;
    if (!canWebGL()) { setFallback(true); return; }
    let cancelled = false;
    import('../three/globe.ts').then(({ mountGlobe }) => {
      if (cancelled || !ref.current) return;
      try {
        handle.current = mountGlobe(ref.current, { reducedMotion: reducedMotion.value, onTap: () => tapRef.current() });
        handle.current.setNodes(nodes, new Set(failing));
        ref.current.dataset.ready = '1';
        ref.current.addEventListener('webglcontextlost', () => setFallback(true), { once: true });
      } catch { setFallback(true); }
    }).catch(() => setFallback(true));
    return () => { cancelled = true; handle.current?.dispose(); handle.current = null; };
  }, [reducedMotion.value, waiting]);

  useEffect(() => { handle.current?.setNodes(nodes, new Set(failing)); }, [nodes.join(','), failing.join(',')]);

  return (
    <div class="globe-wrap">
      {fallback ? <GlobeFallback /> : <canvas ref={ref} style={{ touchAction: 'pan-y' }} aria-hidden="true" />}
      {/* Accessible control layered over the canvas; the canvas itself handles drag. */}
      <button class="globe-btn sr-only" onClick={onTap}>{label}</button>
      {fallback && <button class="globe-btn" onClick={onTap} aria-label={label} />}
    </div>
  );
}

function TerrainFallback() {
  // Layered ridgelines in the same line-screen language.
  const ridges = [0, 1, 2, 3].map((i) => {
    const pts: string[] = [];
    for (let x = 0; x <= 100; x += 2) {
      const y = 40 + i * 14 - Math.max(0, 30 - Math.abs(x - 58 + i * 7) * 0.9) * (1 - i * 0.2) - Math.sin(x * 0.4 + i) * 3;
      pts.push(`${x},${y.toFixed(1)}`);
    }
    return `M0,100 L${pts.join(' L')} L100,100 Z`;
  });
  return (
    <svg class="terrain-fallback" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><pattern id="ls" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="0.5" height="1.6" fill="#f1efe9" /></pattern></defs>
      <rect width="100" height="100" fill="#0b0b0b" />
      {ridges.map((d, i) => <path d={d} fill={i === 0 ? 'url(#ls)' : '#0b0b0b'} stroke="#f1efe9" stroke-opacity={0.5 - i * 0.1} stroke-width="0.3" />)}
    </svg>
  );
}

export function Terrain({ seed, caption }: { seed: string; caption: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [fallback, setFallback] = useState(false);
  const waiting = openingActive.value;
  useEffect(() => {
    if (waiting) return;
    if (!canWebGL()) { setFallback(true); return; }
    let h: { dispose(): void } | null = null;
    let cancelled = false;
    // Defer until the cover text has painted.
    const id = (window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 200)))(() => {
      import('../three/terrain.ts').then(({ mountTerrain }) => {
        if (cancelled || !ref.current) return;
        try { h = mountTerrain(ref.current, seed); ref.current.dataset.ready = '1'; } catch { setFallback(true); }
      }).catch(() => setFallback(true));
    });
    return () => { cancelled = true; (window.cancelIdleCallback ?? clearTimeout)(id as number); h?.dispose(); };
  }, [seed, waiting]);
  return (
    <div class="terrain" role="img" aria-label="Procedurally generated monochrome landscape for this issue">
      {fallback ? <TerrainFallback /> : <canvas ref={ref} aria-hidden="true" />}
      <span class="terrain-caption micro">{caption}</span>
    </div>
  );
}
