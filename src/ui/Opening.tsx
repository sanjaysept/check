// Opening sequence: five quick-cut technology shots drawn live on a canvas, then
// the word RELAY, which lands on the cover's masthead. Decoration only: it never
// holds content back for long, any tap or Escape skips it, it plays once per
// session, and never with reduced motion. Hard cuts only: no bright flashes.
import { useEffect, useRef, useState } from 'preact/hooks';
import { gsap } from 'gsap';
import { claimOpening, openingOff } from '../app/opening.ts';
import * as api from '../app/api.ts';
import { route } from '../app/router.ts';

type Draw = (c: CanvasRenderingContext2D, w: number, h: number, p: number, s: number) => void;

const IVORY = '#f1efe9', EMBER = '#e46a43', OXIDE = '#93321a', GRAPHITE = '#2b2a27', ASH = '#8e8b84', CHARCOAL = '#101010';
/** Seconds per shot. */
export const SHOT_S = 0.62;

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/* ---------- 1. Terrain: hidden-line landscape fly-over ---------- */
const terrainHeight = (x: number, z: number) => {
  const valley = clamp01((Math.abs(x) - 0.5) / 2.4);
  const n = Math.abs(Math.sin(x * 0.9 + z * 0.35) + 0.6 * Math.sin(x * 0.37 - z * 0.8) + 0.25 * Math.sin((x - z) * 2.3));
  return valley * valley * n * 1.3;
};
const drawTerrain: Draw = (c, w, h, _p, s) => {
  const hor = h * 0.4, f = h * 0.62, camY = 0.9, travel = s * 4.2;
  const R = Math.min(w, h) * 0.17, sx = w * 0.64;
  c.save();
  c.beginPath(); c.rect(0, 0, w, hor); c.clip();
  c.strokeStyle = EMBER; c.lineWidth = 1.5;
  c.beginPath(); c.arc(sx, hor, R, Math.PI, 0); c.stroke();
  c.globalAlpha = 0.55;
  for (let k = 1; k < 7; k++) {
    const y = hor - (R * k) / 7, dx = Math.sqrt(Math.max(0, R * R - (hor - y) ** 2));
    c.beginPath(); c.moveTo(sx - dx, y); c.lineTo(sx + dx, y); c.stroke();
  }
  c.restore();
  const dz = 0.32, zNear = 0.42, zFar = 13;
  const xs = Math.max(7, ((w / 2) * zFar) / f + 1);
  const phase = travel % dz;
  c.lineWidth = 1;
  for (let z = zFar - phase; z > zNear; z -= dz) {
    const pts: number[] = [];
    for (let i = 0; i <= 64; i++) {
      const x = -xs + (2 * xs * i) / 64;
      pts.push(w / 2 + (x * f) / z, hor + ((camY - terrainHeight(x, z + travel)) * f) / z);
    }
    c.beginPath(); c.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i]!, pts[i + 1]!);
    c.lineTo(pts[pts.length - 2]!, h + 10); c.lineTo(pts[0]!, h + 10); c.closePath();
    c.fillStyle = CHARCOAL; c.globalAlpha = 1; c.fill();
    c.beginPath(); c.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i]!, pts[i + 1]!);
    c.strokeStyle = IVORY; c.globalAlpha = Math.max(0.08, 1 - z / zFar); c.stroke();
  }
  c.globalAlpha = 1;
};

/* ---------- 2. Silicon: a GPU die, traces racing to the core ---------- */
const TRACES: { pts: [number, number][]; len: number[]; delay: number }[] = (() => {
  const r = rng(7);
  const out: { pts: [number, number][]; len: number[]; delay: number }[] = [];
  for (let i = 0; i < 28; i++) {
    const side = i % 4, u = -0.9 + 1.8 * r();
    let [x, y] = side === 0 ? [u, -1] : side === 1 ? [1, u] : side === 2 ? [u, 1] : [-1, u];
    const pts: [number, number][] = [[x, y]];
    for (let k = 0; k < 4; k++) {
      const horiz = (side % 2 === 1) !== (k % 2 === 1);
      const tx = Math.sign(x) * 0.24, ty = Math.sign(y) * 0.24;
      if (horiz) x = k === 3 ? tx : x + (tx - x) * (0.3 + r() * 0.5);
      else y = k === 3 ? ty : y + (ty - y) * (0.3 + r() * 0.5);
      pts.push([x, y]);
    }
    const len = [0];
    for (let k = 1; k < pts.length; k++) len.push(len[k - 1]! + Math.hypot(pts[k]![0] - pts[k - 1]![0], pts[k]![1] - pts[k - 1]![1]));
    out.push({ pts, len, delay: r() * 0.45 });
  }
  return out;
})();
const BLOCKS = (() => { const r = rng(21); const b: [number, number][] = []; for (let i = 0; i < 40; i++) b.push([Math.floor(r() * 16), Math.floor(r() * 16)]); return b; })();
const drawSilicon: Draw = (c, w, h, p) => {
  const S = Math.min(w, h) * 0.36 * (1.2 - 0.2 * p);
  c.save();
  c.translate(w / 2, h / 2); c.rotate(-0.07 + 0.05 * p); c.scale(S, S);
  c.lineWidth = 1 / S;
  c.fillStyle = '#191817';
  for (const [i, j] of BLOCKS) c.fillRect(-1 + i * 0.125, -1 + j * 0.125, 0.11, 0.11);
  c.strokeStyle = GRAPHITE; c.globalAlpha = 0.7;
  for (let k = 0; k <= 16; k++) {
    c.beginPath(); c.moveTo(-1 + k * 0.125, -1); c.lineTo(-1 + k * 0.125, 1); c.stroke();
    c.beginPath(); c.moveTo(-1, -1 + k * 0.125); c.lineTo(1, -1 + k * 0.125); c.stroke();
  }
  c.globalAlpha = 1; c.strokeStyle = IVORY; c.lineWidth = 1.5 / S; c.strokeRect(-1, -1, 2, 2);
  for (const t of TRACES) {
    const q = clamp01((p * 1.3 - t.delay) / 0.55);
    const total = t.len[t.len.length - 1]!, want = total * q;
    c.strokeStyle = GRAPHITE; c.lineWidth = 1.2 / S;
    c.beginPath(); c.moveTo(t.pts[0]![0], t.pts[0]![1]); for (const pt of t.pts) c.lineTo(pt[0], pt[1]); c.stroke();
    if (q <= 0) continue;
    c.strokeStyle = EMBER; c.lineWidth = 2 / S;
    c.beginPath(); c.moveTo(t.pts[0]![0], t.pts[0]![1]);
    let hx = t.pts[0]![0], hy = t.pts[0]![1];
    for (let k = 1; k < t.pts.length; k++) {
      const a = t.len[k - 1]!, b = t.len[k]!;
      if (want >= b) { hx = t.pts[k]![0]; hy = t.pts[k]![1]; c.lineTo(hx, hy); continue; }
      const f = (want - a) / Math.max(1e-6, b - a);
      hx = t.pts[k - 1]![0] + (t.pts[k]![0] - t.pts[k - 1]![0]) * f; hy = t.pts[k - 1]![1] + (t.pts[k]![1] - t.pts[k - 1]![1]) * f;
      c.lineTo(hx, hy); break;
    }
    c.stroke();
    c.fillStyle = IVORY; c.beginPath(); c.arc(hx, hy, 3 / S, 0, Math.PI * 2); c.fill();
  }
  c.fillStyle = OXIDE; c.fillRect(-0.24, -0.24, 0.48, 0.48);
  c.restore();
  c.fillStyle = IVORY; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `700 ${Math.round(S * 0.13)}px 'JetBrains Mono RELAY', ui-monospace, monospace`;
  c.fillText('16 GB', w / 2, h / 2);
  c.textAlign = 'start'; c.textBaseline = 'alphabetic';
};

/* ---------- 3. Neural: layers of nodes, signals moving through ---------- */
const LAYERS = [4, 7, 9, 7, 3];
const PULSES = (() => {
  const r = rng(3); const out: { l: number; a: number; b: number; ph: number }[] = [];
  for (let i = 0; i < 46; i++) { const l = Math.floor(r() * (LAYERS.length - 1)); out.push({ l, a: Math.floor(r() * LAYERS[l]!), b: Math.floor(r() * LAYERS[l + 1]!), ph: r() }); }
  return out;
})();
const drawNeural: Draw = (c, w, h, p, s) => {
  const z = 1 + 0.09 * p;
  c.save(); c.translate(w / 2, h / 2); c.scale(z, z); c.translate(-w / 2, -h / 2);
  const pos = (l: number, i: number): [number, number] => {
    const n = LAYERS[l]!, span = Math.min(h * 0.68, n * 74);
    return [w * (0.14 + (0.72 * l) / (LAYERS.length - 1)), h / 2 - span / 2 + (n === 1 ? span / 2 : (span * i) / (n - 1))];
  };
  c.strokeStyle = GRAPHITE; c.lineWidth = 1;
  for (let l = 0; l < LAYERS.length - 1; l++) for (let i = 0; i < LAYERS[l]!; i++) for (let j = 0; j < LAYERS[l + 1]!; j++) {
    const [x1, y1] = pos(l, i), [x2, y2] = pos(l + 1, j);
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
  }
  for (const q of PULSES) {
    const u = (s * 1.7 + q.ph) % 1;
    const [x1, y1] = pos(q.l, q.a), [x2, y2] = pos(q.l + 1, q.b);
    c.strokeStyle = EMBER; c.globalAlpha = 0.55; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x1 + (x2 - x1) * u, y1 + (y2 - y1) * u); c.stroke();
    c.globalAlpha = 1; c.fillStyle = EMBER;
    c.beginPath(); c.arc(x1 + (x2 - x1) * u, y1 + (y2 - y1) * u, 2.6, 0, Math.PI * 2); c.fill();
  }
  const r = Math.max(5, Math.min(w, h) * 0.011);
  for (let l = 0; l < LAYERS.length; l++) for (let i = 0; i < LAYERS[l]!; i++) {
    const [x, y] = pos(l, i);
    const lit = Math.sin(s * 9 + l * 1.7 + i * 2.3) > 0.55;
    c.fillStyle = lit ? OXIDE : CHARCOAL; c.strokeStyle = IVORY; c.lineWidth = 1.4;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); c.stroke();
  }
  c.restore();
};

/* ---------- 4. Signal: code streaming past ---------- */
const CODE = [
  "import { Scene, PerspectiveCamera } from 'three'",
  'const adapter = await navigator.gpu.requestAdapter()',
  "model.load('open-weights', { quant: 'q4', vram: 16 })",
  'for (const volume of volumes) await scan(volume)',
  "pcg.graph('forest').seed(1207).spawn()",
  'const plan = await agent.plan(task)',
  'shader.uniforms.uTime.value = clock.elapsed',
  "export default defineConfig({ build: { target: 'es2022' } })",
  'const verified = sources.filter((s) => s.primary)',
  'await comfy.queue(workflow, { steps: 28 })',
  'render(frame, { dpr: Math.min(devicePixelRatio, 2) })',
  'edition.publish({ date, items, verified: true })',
  'const mesh = new InstancedMesh(geometry, material, 4096)',
  'return tokens.slice(0, contextWindow)',
  'timeline.to(camera.position, { z: 4, ease: "expo.out" })',
  'if (vram > 16) note("too large for this GPU")',
];
const KEYWORDS = /^(import|from|const|await|for|of|export|default|return|new|if)$/;
const drawCode: Draw = (c, w, h, _p, s) => {
  const fs = Math.max(12, Math.min(19, w / 50)), lh = fs * 1.6;
  c.font = `500 ${fs}px 'JetBrains Mono RELAY', ui-monospace, monospace`;
  c.textBaseline = 'middle';
  const scroll = s * lh * 13, first = Math.floor(scroll / lh), off = scroll % lh;
  const x0 = Math.max(18, w * 0.07), rows = Math.ceil(h / lh) + 1, active = Math.floor(rows * 0.55);
  for (let row = 0; row < rows; row++) {
    const y = row * lh - off + lh / 2, idx = first + row, line = CODE[idx % CODE.length]!;
    if (row === active) { c.fillStyle = OXIDE; c.globalAlpha = 0.45; c.fillRect(0, y - lh / 2, w, lh); c.globalAlpha = 1; }
    c.fillStyle = ASH; c.fillText(String(idx + 1).padStart(3, ' '), x0, y);
    let x = x0 + fs * 3;
    for (const tok of line.split(/(\s+|[(){}[\],.:;])/)) {
      if (!tok) continue;
      c.fillStyle = KEYWORDS.test(tok) ? EMBER : /^['"]/.test(tok) ? ASH : IVORY;
      c.fillText(tok, x, y);
      x += c.measureText(tok).width;
    }
    if (row === active && Math.floor(s * 8) % 2 === 0) { c.fillStyle = EMBER; c.fillRect(x + 4, y - fs * 0.6, fs * 0.6, fs * 1.2); }
  }
  if (w > 700) {
    const r = rng(first);
    c.fillStyle = GRAPHITE;
    for (let row = 0; row < rows; row++) {
      let hex = '';
      for (let k = 0; k < 4; k++) hex += Math.floor(r() * 65535).toString(16).padStart(4, '0') + ' ';
      c.fillText(hex, w * 0.72, row * lh + off + lh / 2);
    }
  }
  c.textBaseline = 'alphabetic';
  // Keep the corner labels clear: fade the stream out at the top and bottom.
  for (const [y0, y1] of [[0, 64], [h, h - 64]] as const) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, CHARCOAL); g.addColorStop(0.45, CHARCOAL); g.addColorStop(1, 'rgba(16,16,16,0)');
    c.fillStyle = g; c.fillRect(0, Math.min(y0, y1), w, 64);
  }
};

/* ---------- 5. Orbit: wireframe globe, links arcing between sources ---------- */
const ARCS = (() => {
  const r = rng(11); const out: { a: [number, number]; b: [number, number]; d: number }[] = [];
  for (let i = 0; i < 9; i++) {
    const lat = (r() - 0.5) * 2, lon = r() * Math.PI * 2;
    out.push({ a: [lat, lon], b: [Math.max(-1.2, Math.min(1.2, lat + (r() - 0.5) * 1.4)), lon + 0.5 + r() * 1.1], d: r() * 0.4 });
  }
  return out;
})();
const drawOrbit: Draw = (c, w, h, p, s) => {
  const R = Math.min(w, h) * 0.34 * (1.24 - 0.24 * p), cx = w / 2, cy = h * 0.52, rot = s * 1.3 + 0.6, tilt = 0.38;
  const proj = (lat: number, lon: number, alt = 1): [number, number, number] => {
    const x = Math.cos(lat) * Math.sin(lon + rot), y = Math.sin(lat), z = Math.cos(lat) * Math.cos(lon + rot);
    const y2 = y * Math.cos(tilt) - z * Math.sin(tilt), z2 = y * Math.sin(tilt) + z * Math.cos(tilt);
    return [cx + x * R * alt, cy - y2 * R * alt, z2];
  };
  const seg = (a: [number, number, number], b: [number, number, number]) => {
    c.globalAlpha = a[2] > 0 && b[2] > 0 ? 0.85 : 0.14;
    c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
  };
  c.strokeStyle = IVORY; c.lineWidth = 1;
  for (let lat = -60; lat <= 60; lat += 30) {
    let prev = proj((lat * Math.PI) / 180, 0);
    for (let k = 1; k <= 48; k++) { const nx = proj((lat * Math.PI) / 180, (k / 48) * Math.PI * 2); seg(prev, nx); prev = nx; }
  }
  for (let m = 0; m < 12; m++) {
    let prev = proj(-Math.PI / 2, (m / 12) * Math.PI * 2);
    for (let k = 1; k <= 24; k++) { const nx = proj(-Math.PI / 2 + (k / 24) * Math.PI, (m / 12) * Math.PI * 2); seg(prev, nx); prev = nx; }
  }
  c.globalAlpha = 0.6; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = EMBER; c.lineWidth = 1.8;
  for (const a of ARCS) {
    const q = clamp01((p * 1.35 - a.d) / 0.6);
    if (q <= 0) continue;
    c.globalAlpha = 1; c.beginPath();
    for (let k = 0; k <= 30; k++) {
      const u = (k / 30) * q;
      const pt = proj(a.a[0] + (a.b[0] - a.a[0]) * u, a.a[1] + (a.b[1] - a.a[1]) * u, 1 + 0.28 * Math.sin(Math.PI * u));
      if (k === 0) c.moveTo(pt[0], pt[1]); else c.lineTo(pt[0], pt[1]);
    }
    c.stroke();
    const st = proj(a.a[0], a.a[1]);
    c.fillStyle = IVORY; c.globalAlpha = st[2] > 0 ? 1 : 0.3; c.beginPath(); c.arc(st[0], st[1], 2.8, 0, Math.PI * 2); c.fill();
  }
  c.globalAlpha = 1;
};

export const SHOTS: { code: string; label: string; draw: Draw }[] = [
  { code: 'Terrain', label: '3D art and game worlds', draw: drawTerrain },
  { code: 'Silicon', label: 'GPUs and local AI', draw: drawSilicon },
  { code: 'Neural', label: 'Models and agents', draw: drawNeural },
  { code: 'Signal', label: 'Code and the web', draw: drawCode },
  { code: 'Orbit', label: 'Sources worldwide', draw: drawOrbit },
];

/** A cut: three bands of the frame jump sideways for the first frames of a shot. */
function cutSlices(c: CanvasRenderingContext2D, canvas: HTMLCanvasElement, h: number, w: number, dpr: number, seed: number) {
  const r = rng(seed);
  c.setTransform(1, 0, 0, 1, 0, 0);
  for (let k = 0; k < 3; k++) {
    const bh = Math.max(1, Math.round(h * (0.04 + r() * 0.08) * dpr));
    const y = Math.round(r() * Math.max(1, canvas.height - bh));
    c.drawImage(canvas, 0, y, canvas.width, bh, Math.round((r() - 0.5) * w * 0.12 * dpr), y, canvas.width, bh);
  }
}

const timecode = (ms: number) => {
  const f = Math.floor((ms / 1000) * 24);
  return `00:${String(Math.floor(f / 24)).padStart(2, '0')}:${String(f % 24).padStart(2, '0')}`;
};

const dateLine = () => new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

export function Opening() {
  const [play] = useState(claimOpening);
  const [done, setDone] = useState(!play);
  const rootRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wordRef = useRef<HTMLDivElement>(null);
  const finishRef = useRef<() => void>(() => setDone(true));

  useEffect(() => {
    if (!play) return;
    const root = rootRef.current!, canvas = canvasRef.current!, word = wordRef.current!;
    const c = canvas.getContext('2d');
    if (!c) { setDone(true); return; }
    const q = <T extends Element>(sel: string) => root.querySelector(sel) as T;
    const count = q<HTMLElement>('.opening-count'), label = q<HTMLElement>('.opening-label'), tc = q<HTMLElement>('.opening-tc');
    const letters = [...word.children], rule = q<HTMLElement>('.opening-rule');
    let w = 0, h = 0, dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2); w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    };
    resize();
    let shot = 0, shotStart = performance.now(), drawing = true, ended = false, waitTimer = 0;
    const t0 = performance.now();
    const tick = () => {
      if (!drawing) return;
      const now = performance.now(), s = (now - shotStart) / 1000;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.globalAlpha = 1; c.fillStyle = CHARCOAL; c.fillRect(0, 0, w, h);
      SHOTS[shot]!.draw(c, w, h, clamp01(s / SHOT_S), s);
      if (s < 0.07) cutSlices(c, canvas, h, w, dpr, shot * 97 + Math.floor(s * 60));
      tc.textContent = timecode(now - t0);
    };
    gsap.ticker.add(tick);
    let tl: gsap.core.Timeline | null = null;

    const finish = () => {
      if (ended) return;
      ended = true; drawing = false; clearTimeout(waitTimer); tl?.kill();
      gsap.to(root, { opacity: 0, duration: 0.28, ease: 'power1.out', onComplete: () => setDone(true) });
    };
    finishRef.current = finish;

    const land = () => {
      if (ended) return;
      const target = document.getElementById('masthead-word');
      if (!target) {
        // The briefing is still loading: hold the word until the cover is there.
        if (api.mode.value === 'loading' && performance.now() - t0 < 30_000) { root.dataset.phase = 'wait'; waitTimer = window.setTimeout(land, 150); return; }
        finish(); return;
      }
      const r = target.getBoundingClientRect(), cur = word.getBoundingClientRect();
      if (route.value.name !== 'today' || r.width < 40 || r.bottom < 0 || r.top > window.innerHeight) { finish(); return; }
      root.dataset.phase = 'land';
      const fs = parseFloat(getComputedStyle(target).fontSize);
      gsap.set(word, { position: 'fixed', left: cur.left, top: cur.top, width: cur.width, right: 'auto', margin: 0, transform: 'none' });
      tl = gsap.timeline({ onComplete: () => { ended = true; setDone(true); } })
        .to(q('.opening-hud'), { opacity: 0, duration: 0.2 }, 0)
        .to([rule, q('.opening-skip'), q('.opening-date')], { opacity: 0, duration: 0.2 }, 0)
        .to(word, { left: r.left, top: r.top, width: r.width, fontSize: fs, duration: 0.8, ease: 'expo.inOut' }, 0)
        .to(bgRef.current, { opacity: 0, duration: 0.5, ease: 'power1.inOut' }, 0.35)
        .to(word, { opacity: 0, duration: 0.2 });
    };

    const mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.set(letters, { opacity: 0, yPercent: 45 });
      gsap.set(rule, { scaleX: 0 });
      const t = gsap.timeline();
      SHOTS.forEach((sh, i) => t.call(() => {
        shot = i; shotStart = performance.now();
        root.dataset.shot = String(i + 1);
        count.textContent = `${String(i + 1).padStart(2, '0')} / ${String(SHOTS.length).padStart(2, '0')}`;
        label.textContent = `${sh.code}. ${sh.label}`;
      }, [], i * SHOT_S));
      const end = SHOTS.length * SHOT_S;
      t.call(() => { drawing = false; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = CHARCOAL; c.fillRect(0, 0, canvas.width, canvas.height); root.dataset.phase = 'word'; label.textContent = ''; count.textContent = ''; }, [], end);
      t.to(letters, { opacity: 1, yPercent: 0, duration: 0.5, ease: 'expo.out', stagger: 0.05 }, end + 0.08);
      t.to(rule, { scaleX: 1, duration: 0.5, ease: 'expo.inOut' }, end + 0.25);
      t.call(land, [], end + 1.15);
      tl = t;
    });
    mm.add('(prefers-reduced-motion: reduce)', () => finish());

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(); };
    const onHide = () => { if (document.hidden) finish(); };
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onHide);
    const unsub = openingOff.subscribe((off) => { if (off) finish(); });
    return () => {
      gsap.ticker.remove(tick); mm.revert(); tl?.kill(); clearTimeout(waitTimer); unsub();
      window.removeEventListener('resize', resize); window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  if (done) return null;
  return (
    <div class="opening" ref={rootRef} data-shot="1" data-phase="shots" onPointerDown={() => finishRef.current()}>
      <div class="opening-bg" ref={bgRef}><canvas class="opening-canvas" ref={canvasRef} aria-hidden="true" /></div>
      <div class="opening-hud" aria-hidden="true">
        <span class="opening-corner tl" /><span class="opening-corner tr" /><span class="opening-corner bl" /><span class="opening-corner br" />
        <span class="opening-brand">RELAY</span>
        <span class="opening-meta"><span class="opening-count">01 / 05</span> <span class="opening-tc">00:00:00</span></span>
        <span class="opening-label">{`${SHOTS[0]!.code}. ${SHOTS[0]!.label}`}</span>
      </div>
      <div class="opening-word" ref={wordRef} aria-hidden="true">{'RELAY'.split('').map((l) => <span>{l}</span>)}</div>
      <div class="opening-under" aria-hidden="true">
        <span class="opening-rule" />
        <span class="opening-date">{dateLine()}</span>
        <span class="opening-wait">Opening your briefing</span>
      </div>
      <button type="button" class="opening-skip" onPointerDown={(e) => e.stopPropagation()} onClick={() => finishRef.current()}>Skip</button>
    </div>
  );
}
