// Opening sequence: one quick-cut shot per volume (fourteen) and a closing shot of
// the sources, drawn live on a 2D canvas, then the word RELAY lands on the cover's
// masthead. Decoration only: any tap or Escape skips it, it plays once per session,
// never with reduced motion, and the owner can turn it off in Settings.
// Hard cuts with a short punch-in, no bright flashes: every shot stays a dark frame
// with thin lines, and no shot is shorter than 0.36 s (under three cuts a second).
// Smoothness: the app's pages and its WebGL wait until the shots are over, geometry
// is built once, strokes are batched, and the canvas resolution drops if frames slip.
import { useEffect, useRef, useState } from 'preact/hooks';
import { gsap } from 'gsap';
import { openingOff, openingPhase } from '../app/opening.ts';
import * as api from '../app/api.ts';
import { route } from '../app/router.ts';
import { CATEGORIES } from '../../shared/categories.ts';

type Ctx = CanvasRenderingContext2D;
/** Draws one frame of a shot: p runs 0..1 over the shot, s is seconds into it. */
type Draw = (c: Ctx, w: number, h: number, p: number, s: number) => void;

const IVORY = '#f1efe9', EMBER = '#e46a43', GRAPHITE = '#2a2b2d', LINE = '#3d3e41', ASH = '#8e8b84', CHARCOAL = '#101010', PANEL = '#1b1c1e';
const MONO = "'JetBrains Mono RELAY', ui-monospace, Menlo, monospace";
const TAU = Math.PI * 2;
/** The punch-in at each cut, in seconds. */
const PUNCH = 0.11;

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const lazy = <T,>(make: () => T) => { let v: T | undefined; return () => (v ??= make()); };

const widths = new Map<string, number>();
/** Text width, cached: measuring every frame is a real cost on tablets. Set c.font first. */
function tw(c: Ctx, text: string): number {
  const key = c.font + '|' + text;
  let v = widths.get(key);
  if (v === undefined) { v = c.measureText(text).width; widths.set(key, v); }
  return v;
}

/* ---------- 01 3D art: a sculpted mesh turning on a stand ---------- */
const ICO = lazy(() => {
  const g = (1 + Math.sqrt(5)) / 2;
  const norm = (p: number[]) => { const l = Math.hypot(p[0]!, p[1]!, p[2]!); return [p[0]! / l, p[1]! / l, p[2]! / l]; };
  const v: number[][] = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map(norm);
  let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let k = 0; k < 2; k++) {
    const cache = new Map<string, number>(), nf: number[][] = [];
    const mid = (a: number, b: number) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      let m = cache.get(key);
      if (m === undefined) { m = v.length; v.push(norm([(v[a]![0]! + v[b]![0]!) / 2, (v[a]![1]! + v[b]![1]!) / 2, (v[a]![2]! + v[b]![2]!) / 2])); cache.set(key, m); }
      return m;
    };
    for (const [a, b, c] of f) { const ab = mid(a!, b!), bc = mid(b!, c!), ca = mid(c!, a!); nf.push([a!, ab, ca], [b!, bc, ab], [c!, ca, bc], [ab, bc, ca]); }
    f = nf;
  }
  const seen = new Set<string>(), e: number[] = [];
  for (const [a, b, c] of f) for (const [x, y] of [[a!, b!], [b!, c!], [c!, a!]] as const) {
    const key = x < y ? `${x}_${y}` : `${y}_${x}`;
    if (!seen.has(key)) { seen.add(key); e.push(Math.min(x, y), Math.max(x, y)); }
  }
  return { v: Float32Array.from(v.flat()), e, n: v.length, out: new Float32Array(v.length * 3) };
});
const drawMesh: Draw = (c, w, h, p, s) => {
  const { v, e, n, out } = ICO();
  const R = Math.min(w, h) * 0.29 * (1 + 0.07 * p), cx = w / 2, cy = h * 0.47;
  const ry = s * 1.25 + 0.5, cY = Math.cos(ry), sY = Math.sin(ry), cX = Math.cos(0.42), sX = Math.sin(0.42);
  for (let i = 0; i < n; i++) {
    let x = v[i * 3]!, y = v[i * 3 + 1]!, z = v[i * 3 + 2]!;
    const d = 1 + 0.13 * Math.sin(3.1 * x + 2.2 * s) * Math.cos(2.7 * y - 1.4 * s) + 0.07 * Math.sin(5 * z + 3 * s);
    x *= d; y *= d; z *= d;
    const X = x * cY + z * sY, Z = -x * sY + z * cY;
    const Y2 = y * cX - Z * sX, Z2 = y * sX + Z * cX, k = 3.4 / (3.4 - Z2);
    out[i * 3] = cx + X * R * k; out[i * 3 + 1] = cy - Y2 * R * k; out[i * 3 + 2] = Z2;
  }
  // Stand: an ellipse with a tick turning on it.
  c.lineWidth = 1; c.strokeStyle = LINE;
  c.beginPath(); c.ellipse(cx, cy + R * 1.22, R * 1.1, R * 0.17, 0, 0, TAU); c.stroke();
  c.fillStyle = EMBER; c.fillRect(cx + Math.cos(ry) * R * 1.1 - 2, cy + R * 1.22 + Math.sin(ry) * R * 0.17 - 2, 4, 4);
  for (const front of [false, true]) {
    c.beginPath();
    for (let k = 0; k < e.length; k += 2) {
      const a = e[k]!, b = e[k + 1]!;
      if ((out[a * 3 + 2]! + out[b * 3 + 2]! > -0.2) !== front) continue;
      c.moveTo(out[a * 3]!, out[a * 3 + 1]!); c.lineTo(out[b * 3]!, out[b * 3 + 1]!);
    }
    c.strokeStyle = front ? IVORY : LINE; c.globalAlpha = front ? 0.85 : 1; c.stroke();
  }
  c.globalAlpha = 1; c.fillStyle = EMBER; c.beginPath();
  for (let i = 0; i < n; i += 9) if (out[i * 3 + 2]! > 0.1) c.rect(out[i * 3]! - 1.5, out[i * 3 + 1]! - 1.5, 3, 3);
  c.fill();
};

/* ---------- 02 Game dev: hidden-line terrain fly-over ---------- */
const terrainHeight = (x: number, z: number) => {
  const valley = clamp01((Math.abs(x) - 0.5) / 2.4);
  const n = Math.abs(Math.sin(x * 0.9 + z * 0.35) + 0.6 * Math.sin(x * 0.37 - z * 0.8) + 0.25 * Math.sin((x - z) * 2.3));
  return valley * valley * n * 1.3;
};
const ROW = new Float32Array(98);
const drawTerrain: Draw = (c, w, h, _p, s) => {
  const hor = h * 0.4, f = h * 0.62, camY = 0.9, travel = s * 4.4;
  const R = Math.min(w, h) * 0.17, sx = w * 0.64;
  c.save();
  c.translate(w / 2, h / 2); c.rotate(0.035 * Math.sin(s * 2.4)); c.translate(-w / 2, -h / 2);
  c.strokeStyle = EMBER; c.lineWidth = 1.5;
  c.beginPath(); c.arc(sx, hor, R, Math.PI, 0);
  for (let k = 1; k < 7; k++) {
    const y = hor - (R * k) / 7, dx = Math.sqrt(Math.max(0, R * R - (hor - y) ** 2));
    c.moveTo(sx - dx, y); c.lineTo(sx + dx, y);
  }
  c.globalAlpha = 0.6; c.stroke(); c.globalAlpha = 1;
  const dz = 0.4, zNear = 0.42, zFar = 12, xs = Math.max(7, ((w / 2) * zFar) / f + 1), phase = travel % dz;
  c.lineWidth = 1; c.fillStyle = CHARCOAL; c.strokeStyle = IVORY;
  for (let z = zFar - phase; z > zNear; z -= dz) {
    for (let i = 0; i <= 48; i++) {
      const x = -xs + (2 * xs * i) / 48;
      ROW[i * 2] = w / 2 + (x * f) / z; ROW[i * 2 + 1] = hor + ((camY - terrainHeight(x, z + travel)) * f) / z;
    }
    // Hidden lines: fill from the ridge down to this row's flat ground line only. Every row
    // behind lies above that line, so this hides the same lines with far less painting.
    const ground = hor + (camY * f) / z + 1;
    c.beginPath(); c.moveTo(ROW[0]!, ROW[1]!);
    for (let i = 1; i <= 48; i++) c.lineTo(ROW[i * 2]!, ROW[i * 2 + 1]!);
    c.globalAlpha = 1; c.lineTo(ROW[96]!, ground); c.lineTo(ROW[0]!, ground); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(ROW[0]!, ROW[1]!);
    for (let i = 1; i <= 48; i++) c.lineTo(ROW[i * 2]!, ROW[i * 2 + 1]!);
    c.globalAlpha = Math.max(0.08, 1 - z / zFar); c.stroke();
  }
  c.restore();
  // Reticle.
  const rx = w / 2, ry = h * 0.62, r = Math.max(10, Math.min(w, h) * 0.022);
  c.globalAlpha = 1; c.strokeStyle = EMBER; c.lineWidth = 1.5; c.beginPath();
  c.moveTo(rx - r * 2, ry); c.lineTo(rx - r, ry); c.moveTo(rx + r, ry); c.lineTo(rx + r * 2, ry);
  c.moveTo(rx, ry - r * 2); c.lineTo(rx, ry - r); c.moveTo(rx, ry + r); c.lineTo(rx, ry + r * 2);
  c.stroke();
};

/* ---------- 03 LLMs: a sentence generated token by token, with the next-token odds ---------- */
const TOKENS = ['Every', ' claim', ' links', ' to', ' its', ' original', ' source', '.'];
const ALTS = [['Each', 'All', 'The', 'One'], [' item', ' story', ' note', ' fact'], [' cites', ' points', ' goes', ' maps'], [' back', ' right', ' out', ' up'], [' the', ' one', ' a', ' that'], [' primary', ' first', ' official', ' public'], [' page', ' post', ' paper', ' link'], [',', ';', '!', ' and']];
const ODDS = [0.62, 0.16, 0.1, 0.07, 0.05];
const drawTokens: Draw = (c, w, h, p, s) => {
  const fs = Math.round(Math.max(22, Math.min(52, w / 16))), x0 = Math.max(24, w * 0.1), maxX = w - x0;
  const q = p * 1.15 * TOKENS.length, shown = Math.min(TOKENS.length, Math.floor(q) + 1);
  let y = h * 0.34;
  c.textBaseline = 'alphabetic';
  c.font = `500 ${Math.round(fs * 0.42)}px ${MONO}`; c.fillStyle = ASH;
  c.fillText('> summarise today', x0, y - fs * 1.4);
  c.font = `600 ${fs}px ${MONO}`;
  let x = x0;
  for (let k = 0; k < shown; k++) {
    const t = TOKENS[k]!, wd = tw(c, t);
    if (x + wd > maxX && k > 0) { x = x0; y += fs * 1.4; }
    const last = k === shown - 1;
    c.fillStyle = last ? EMBER : IVORY; c.fillText(t, x, y);
    c.fillStyle = last ? EMBER : LINE; c.fillRect(x + 3, y + fs * 0.24, Math.max(4, wd - 6), 2);
    x += wd;
  }
  if (Math.floor(s * 9) % 2 === 0) { c.fillStyle = EMBER; c.fillRect(x + 6, y - fs * 0.78, fs * 0.5, fs * 0.92); }
  // The odds for the token being chosen now.
  const k = Math.min(shown - 1, TOKENS.length - 1), grow = easeOut(clamp01((q - Math.floor(q)) * 2.2));
  const cands = [TOKENS[k]!, ...ALTS[k]!], ls = Math.round(Math.max(12, fs * 0.36)), rowH = ls * 1.9;
  const top = y + fs * 1.5, barX = x0 + ls * 7, barMax = Math.min(w * 0.42, 380);
  c.font = `500 ${ls}px ${MONO}`;
  c.fillStyle = ASH; c.fillText('next token', x0, top - rowH * 0.5);
  for (let r = 0; r < cands.length; r++) {
    const ry = top + r * rowH, odds = ODDS[r]! * grow;
    c.fillStyle = r === 0 ? IVORY : ASH; c.fillText(JSON.stringify(cands[r]!), x0, ry + ls * 0.35);
    c.fillStyle = r === 0 ? EMBER : LINE; c.fillRect(barX, ry - ls * 0.45, barMax * odds, ls * 0.9);
    c.fillStyle = r === 0 ? IVORY : ASH; c.fillText(odds.toFixed(2), barX + barMax * odds + 10, ry + ls * 0.35);
  }
};

/* ---------- 04 Agents: a plan calling its tools in turn ---------- */
const TOOLS = ['search', 'fetch', 'read', 'verify', 'run', 'write'];
const CALLS = ['search(query)', 'fetch(url)', 'read(page)', 'verify(claim)', 'run(code)', 'write(summary)'];
const drawAgents: Draw = (c, w, h, p, s) => {
  const U = Math.min(w, h), wide = w > 760, cx = w * (wide ? 0.6 : 0.5), cy = h * 0.47, R = U * 0.3 * (1 + 0.05 * p);
  const rot = s * 0.35 - 0.3, n = TOOLS.length, q = p * n * 1.05, active = Math.min(n - 1, Math.floor(q)), u = q >= n ? 1 : q - Math.floor(q);
  const pos = (i: number): [number, number] => { const a = rot + (i / n) * TAU - Math.PI / 2; return [cx + Math.cos(a) * R, cy + Math.sin(a) * R * 0.92]; };
  c.lineWidth = 1.2; c.strokeStyle = LINE; c.beginPath();
  for (let i = 0; i < n; i++) { const [x, y] = pos(i); c.moveTo(cx, cy); c.lineTo(x, y); }
  c.stroke();
  c.strokeStyle = IVORY; c.globalAlpha = 0.5; c.beginPath();
  for (let i = 0; i < active; i++) { const [x, y] = pos(i); c.moveTo(cx, cy); c.lineTo(x, y); }
  c.stroke(); c.globalAlpha = 1;
  const [ax, ay] = pos(active), t = u < 0.5 ? u * 2 : 2 - u * 2;
  c.strokeStyle = EMBER; c.lineWidth = 2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(ax, ay); c.stroke();
  c.fillStyle = EMBER; c.beginPath(); c.arc(cx + (ax - cx) * t, cy + (ay - cy) * t, 4.5, 0, TAU); c.fill();
  const cr = Math.max(26, U * 0.065);
  c.fillStyle = CHARCOAL; c.strokeStyle = IVORY; c.lineWidth = 1.5;
  c.beginPath(); c.arc(cx, cy, cr, 0, TAU); c.fill(); c.stroke();
  const fs = Math.round(Math.max(12, Math.min(16, U / 50)));
  c.font = `600 ${fs}px ${MONO}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = IVORY; c.fillText('agent', cx, cy);
  for (let i = 0; i < n; i++) {
    const [x, y] = pos(i), on = i <= active;
    c.fillStyle = on ? EMBER : CHARCOAL; c.fillRect(x - 6, y - 6, 12, 12);
    if (!on) { c.strokeStyle = IVORY; c.lineWidth = 1.2; c.strokeRect(x - 6, y - 6, 12, 12); }
    const ox = (x - cx) / R, oy = (y - cy) / R;
    c.fillStyle = i === active ? IVORY : ASH; c.fillText(TOOLS[i]!, x + ox * fs * 2.6, y + oy * fs * 1.6);
  }
  c.textAlign = 'start';
  if (wide) {
    const lx = w * 0.07; let ly = h * 0.3;
    for (let i = 0; i <= active; i++) {
      c.fillStyle = i === active ? IVORY : ASH; c.fillText(`${String(i + 1).padStart(2, '0')}  ${CALLS[i]}`, lx, ly);
      ly += fs * 1.9;
    }
  }
  c.textBaseline = 'alphabetic';
};

/* ---------- 05 Open models: a GPU die, traces racing to a 16 GB core ---------- */
type Trace = { pts: [number, number][]; len: number[]; delay: number };
const DIE = lazy(() => {
  const r = rng(7), traces: Trace[] = [];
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
    traces.push({ pts, len, delay: r() * 0.45 });
  }
  const r2 = rng(21), blocks: [number, number][] = [];
  for (let i = 0; i < 40; i++) blocks.push([Math.floor(r2() * 16), Math.floor(r2() * 16)]);
  return { traces, blocks };
});
const drawSilicon: Draw = (c, w, h, p) => {
  const { traces, blocks } = DIE();
  const S = Math.min(w, h) * 0.36 * (1.2 - 0.2 * p);
  c.save();
  c.translate(w / 2, h / 2); c.rotate(-0.07 + 0.05 * p); c.scale(S, S);
  c.fillStyle = PANEL; c.beginPath();
  for (const [i, j] of blocks) c.rect(-1 + i * 0.125, -1 + j * 0.125, 0.11, 0.11);
  c.fill();
  c.strokeStyle = LINE; c.lineWidth = 1 / S; c.globalAlpha = 0.7; c.beginPath();
  for (let k = 0; k <= 16; k++) { c.moveTo(-1 + k * 0.125, -1); c.lineTo(-1 + k * 0.125, 1); c.moveTo(-1, -1 + k * 0.125); c.lineTo(1, -1 + k * 0.125); }
  c.stroke(); c.globalAlpha = 1;
  c.strokeStyle = IVORY; c.lineWidth = 1.5 / S; c.strokeRect(-1, -1, 2, 2);
  c.strokeStyle = LINE; c.lineWidth = 1.2 / S; c.beginPath();
  for (const t of traces) { c.moveTo(t.pts[0]![0], t.pts[0]![1]); for (const pt of t.pts) c.lineTo(pt[0], pt[1]); }
  c.stroke();
  const heads: [number, number][] = [];
  c.strokeStyle = EMBER; c.lineWidth = 2 / S; c.beginPath();
  for (const t of traces) {
    const q = clamp01((p * 1.3 - t.delay) / 0.55);
    if (q <= 0) continue;
    const want = t.len[t.len.length - 1]! * q;
    c.moveTo(t.pts[0]![0], t.pts[0]![1]);
    let hx = t.pts[0]![0], hy = t.pts[0]![1];
    for (let k = 1; k < t.pts.length; k++) {
      const a = t.len[k - 1]!, b = t.len[k]!;
      if (want >= b) { hx = t.pts[k]![0]; hy = t.pts[k]![1]; c.lineTo(hx, hy); continue; }
      const f = (want - a) / Math.max(1e-6, b - a);
      hx = t.pts[k - 1]![0] + (t.pts[k]![0] - t.pts[k - 1]![0]) * f; hy = t.pts[k - 1]![1] + (t.pts[k]![1] - t.pts[k - 1]![1]) * f;
      c.lineTo(hx, hy); break;
    }
    heads.push([hx, hy]);
  }
  c.stroke();
  c.fillStyle = IVORY; c.beginPath();
  for (const [x, y] of heads) { c.moveTo(x + 3 / S, y); c.arc(x, y, 3 / S, 0, TAU); }
  c.fill();
  c.fillStyle = CHARCOAL; c.fillRect(-0.24, -0.24, 0.48, 0.48);
  c.strokeStyle = EMBER; c.lineWidth = 2 / S; c.strokeRect(-0.24, -0.24, 0.48, 0.48);
  c.restore();
  c.fillStyle = IVORY; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `700 ${Math.round(S * 0.13)}px ${MONO}`;
  c.fillText('16 GB', w / 2, h / 2);
  c.textAlign = 'start'; c.textBaseline = 'alphabetic';
};

/* ---------- 06 Video editing: tracks, a playhead and razor cuts ---------- */
const EDIT = lazy(() => {
  const r = rng(5), names = ['intro', 'b-roll', 'demo', 'title', 'cutaway', 'outro', 'detail', 'wide'];
  const tracks = [0, 1, 2, 3].map((t) => {
    const clips: { a: number; b: number; name: string }[] = [];
    let x = r() * 1.5;
    while (x < 34) { const len = 1.6 + r() * 3.6; clips.push({ a: x, b: x + len, name: names[Math.floor(r() * names.length)]! }); x += len + (t < 2 ? r() * 0.6 : 0.1); }
    return clips;
  });
  const wave = Array.from({ length: 420 }, (_, i) => 0.2 + 0.8 * Math.abs(Math.sin(i * 0.37) * Math.sin(i * 0.071 + 1) + 0.25 * Math.sin(i * 1.7)) * r());
  return { tracks, wave, cuts: [4.6, 6.1, 7.4, 8.9, 10.2, 11.8, 13.1] };
});
const drawTimeline: Draw = (c, w, h, p, s) => {
  const { tracks, wave, cuts } = EDIT();
  const U = Math.min(w, h), left = Math.max(58, w * 0.09), right = w - Math.max(20, w * 0.05);
  const th = Math.max(30, Math.min(64, U * 0.08)), gap = 6, top = h * 0.32;
  const span = 13 - 3 * p, start = 1.5 + s * 1.3, pps = (right - left) / span, X = (t: number) => left + (t - start) * pps;
  const ls = Math.round(Math.max(11, Math.min(14, U / 60)));
  c.font = `500 ${ls}px ${MONO}`; c.textBaseline = 'middle';
  // Ruler.
  const ry = top - 30;
  c.strokeStyle = LINE; c.lineWidth = 1; c.beginPath();
  for (let t = Math.ceil(start * 2) / 2; t < start + span; t += 0.5) { const x = X(t), major = t % 2 === 0; c.moveTo(x, ry + (major ? 0 : 8)); c.lineTo(x, ry + 16); }
  c.stroke();
  c.fillStyle = ASH;
  for (let t = Math.ceil(start / 2) * 2; t < start + span - 1; t += 2) c.fillText(`00:${String(t).padStart(2, '0')}`, X(t) + 4, ry + 4);
  const head = start + span * (0.22 + 0.6 * p), hx = X(head);
  tracks.forEach((clips, ti) => {
    const y = top + ti * (th + gap), video = ti < 2;
    c.fillStyle = ASH; c.fillText(['V2', 'V1', 'A1', 'A2'][ti]!, left - ls * 3, y + th / 2);
    c.fillStyle = video ? PANEL : '#151618'; c.strokeStyle = IVORY; c.globalAlpha = 1;
    const outline = new Path2D(), waves = new Path2D();
    for (const k of clips) {
      const xa = Math.max(left, X(k.a)), xb = Math.min(right, X(k.b));
      if (xb - xa < 2) continue;
      c.fillRect(xa, y, xb - xa, th); outline.rect(xa + 0.5, y + 0.5, xb - xa - 1, th - 1);
      if (!video) for (let x = xa + 3; x < xb - 2; x += 4) { const a = wave[Math.floor(x) % wave.length]! * th * 0.38; waves.rect(x, y + th / 2 - a, 2, a * 2); }
      else if (xb - xa > ls * 6) { c.fillStyle = ASH; c.fillText(k.name, xa + 8, y + th / 2); c.fillStyle = PANEL; }
      if (video && head >= k.a && head < k.b && ti === 1) { c.strokeStyle = EMBER; c.lineWidth = 2; c.strokeRect(xa + 1, y + 1, xb - xa - 2, th - 2); c.strokeStyle = IVORY; c.lineWidth = 1; }
    }
    c.globalAlpha = 0.5; c.stroke(outline);
    c.fillStyle = IVORY; c.globalAlpha = 0.45; c.fill(waves); c.globalAlpha = 1;
  });
  const bottom = top + 4 * (th + gap);
  // Razor cuts made as the playhead passes.
  c.strokeStyle = EMBER; c.lineWidth = 2; c.beginPath();
  for (const t of cuts) if (t < head && t > start && t < start + span) { const x = X(t); c.moveTo(x, top - 4); c.lineTo(x, top + 2 * (th + gap) - gap + 4); }
  c.stroke();
  c.fillStyle = EMBER; c.fillRect(hx - 1, ry, 2, bottom - ry); c.fillRect(hx - 6, ry - 2, 12, 10);
  c.textBaseline = 'alphabetic';
};

/* ---------- 07 Image AI: noise resolving into a mountain and a sun ---------- */
const DOTS = lazy(() => {
  const r = rng(17), N = 1700, tx = new Float32Array(N), ty = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N);
  let i = 0, sun = 0;
  const ridge = (x: number) => (Math.abs(x) < 0.09 ? -0.29 : -0.29 + 0.8 * (Math.abs(x) - 0.09) ** 0.62);
  while (i < N * 0.8) { const x = -1 + 2 * r(), y = -0.32 + 0.88 * r(); if (y > ridge(x) && y < 0.55) { tx[i] = x; ty[i] = y; i++; } }
  sun = i;
  while (i < N) { const a = r() * TAU, d = Math.sqrt(r()) * 0.19; tx[i] = 0.55 + Math.cos(a) * d; ty[i] = -0.52 + Math.sin(a) * d; i++; }
  for (let k = 0; k < N; k++) { nx[k] = (r() - 0.5) * 2.8; ny[k] = (r() - 0.5) * 2.1; }
  return { N, sun, tx, ty, nx, ny };
});
const drawDiffusion: Draw = (c, w, h, p, s) => {
  const { N, sun, tx, ty, nx, ny } = DOTS();
  const S = Math.min(w, h) * 0.4, cx = w / 2, cy = h * 0.48, e = easeOut(clamp01(p * 1.2)), amp = (1 - e) ** 2, j = (1 - e) * 0.03;
  c.strokeStyle = LINE; c.lineWidth = 1; c.strokeRect(cx - S * 1.08, cy - S * 0.86, S * 2.16, S * 1.56);
  for (const [a, b, col] of [[0, sun, IVORY], [sun, N, EMBER]] as const) {
    c.fillStyle = col; c.beginPath();
    for (let i = a; i < b; i++) c.rect(cx + (tx[i]! + nx[i]! * amp + Math.sin(i * 12.9 + s * 30) * j) * S, cy + (ty[i]! + ny[i]! * amp) * S, 1.8, 1.8);
    c.fill();
  }
  c.globalAlpha = e; c.strokeStyle = IVORY; c.beginPath(); c.moveTo(cx - S, cy + 0.56 * S); c.lineTo(cx + S, cy + 0.56 * S); c.stroke(); c.globalAlpha = 1;
  const ls = Math.round(Math.max(11, Math.min(14, S / 22)));
  c.font = `500 ${ls}px ${MONO}`; c.fillStyle = ASH;
  c.fillText(`step ${String(Math.round(e * 28)).padStart(2, '0')} / 28`, cx - S * 1.08, cy + S * 0.86 + ls * 1.8);
  c.textAlign = 'end'; c.fillText('seed 1207', cx + S * 1.08, cy + S * 0.86 + ls * 1.8); c.textAlign = 'start';
};

/* ---------- 08 Video AI: generated frames running through a film strip ---------- */
const drawFilm: Draw = (c, w, h, p, s) => {
  const U = Math.min(w, h), H = Math.max(110, Math.min(280, U * 0.34)), fw = H * 1.25, gap = H * 0.09, step = fw + gap;
  const speed = fw * 2.6, travel = s * speed, offset = travel % step, base = Math.floor(travel / step);
  const stripW = Math.hypot(w, h) * 1.1, ls = Math.round(Math.max(10, Math.min(13, H / 16)));
  c.save();
  c.translate(w / 2, h / 2); c.rotate(-0.1 + 0.04 * p);
  c.fillStyle = PANEL; c.fillRect(-stripW / 2, -H / 2 - H * 0.17, stripW, H * 1.34);
  c.fillStyle = CHARCOAL; c.beginPath();
  for (let x = -stripW / 2 - (travel % (H * 0.16)); x < stripW / 2; x += H * 0.16) { c.rect(x, -H / 2 - H * 0.13, H * 0.08, H * 0.07); c.rect(x, H / 2 + H * 0.06, H * 0.08, H * 0.07); }
  c.fill();
  const n = Math.ceil(stripW / step) + 2, x0 = -stripW / 2 - offset;
  const frames = new Path2D(), horizon = new Path2D(), balls = new Path2D();
  let centre = 0, best = Infinity;
  c.font = `500 ${ls}px ${MONO}`; c.fillStyle = ASH;
  for (let k = 0; k < n; k++) {
    const x = x0 + k * step, idx = base + k;
    frames.rect(x, -H / 2, fw, H);
    horizon.moveTo(x + 6, H * 0.2); horizon.lineTo(x + fw - 6, H * 0.2);
    const ph = (idx * 0.13) % 1, bx = x + fw * (0.14 + 0.72 * ph), by = H * 0.2 - H * 0.07 - H * 0.55 * 4 * ph * (1 - ph);
    balls.moveTo(bx + H * 0.055, by); balls.arc(bx, by, H * 0.055, 0, TAU);
    c.fillText(`F${String(idx).padStart(4, '0')}`, x + 8, H / 2 - 10);
    if (Math.abs(x + fw / 2) < best) { best = Math.abs(x + fw / 2); centre = x; }
  }
  c.strokeStyle = IVORY; c.lineWidth = 1; c.globalAlpha = 0.5; c.stroke(frames); c.globalAlpha = 0.35; c.stroke(horizon);
  c.globalAlpha = 1; c.fillStyle = EMBER; c.fill(balls);
  c.strokeStyle = EMBER; c.lineWidth = 2; c.strokeRect(centre, -H / 2, fw, H);
  c.fillRect(centre, H / 2 + H * 0.2, fw * clamp01(p * 1.4), 3);
  c.restore();
};

/* ---------- 09 ComfyUI: nodes and noodles with data moving through ---------- */
type GNode = { title: string; x: number; y: number; w: number; h: number; lines: string[] };
const NODES: GNode[] = [
  { title: 'Load Checkpoint', x: 0, y: 0.16, w: 0.34, h: 0.36, lines: ['ckpt  model.safetensors'] },
  { title: 'CLIP Text Encode', x: 0.44, y: 0, w: 0.34, h: 0.24, lines: ['text  a mountain at dawn'] },
  { title: 'KSampler', x: 0.88, y: 0.14, w: 0.32, h: 0.44, lines: ['steps 20', 'cfg   7.0', 'seed  1207'] },
  { title: 'VAE Decode', x: 1.3, y: 0.1, w: 0.28, h: 0.2, lines: [] },
  { title: 'Save Image', x: 1.68, y: 0.06, w: 0.32, h: 0.4, lines: [] },
];
const LINKS: [number, number, number, number][] = [[0, 0.42, 2, 0.36], [0, 0.6, 1, 0.55], [1, 0.62, 2, 0.52], [2, 0.5, 3, 0.48], [0, 0.78, 3, 0.78], [3, 0.55, 4, 0.32]];
const drawNodes: Draw = (c, w, h, p, s) => {
  const worldW = 2, worldH = 0.58, fit = Math.min((w * 0.88) / worldW, (h * 0.7) / worldH), k = Math.max(fit * 1.18, 260);
  const span = worldW * k, panMax = Math.max(0, span - w * 0.88);
  const ox = (w - Math.min(span, w * 0.88)) / 2 - panMax * easeOut(p) + (1 - p) * 12, oy = h * 0.46 - (worldH * k) / 2;
  const P = (x: number, y: number): [number, number] => [ox + x * k, oy + y * k];
  const end = (i: number, f: number, out: boolean): [number, number] => { const n = NODES[i]!; return P(out ? n.x + n.w : n.x, n.y + n.h * f); };
  const curves = LINKS.map(([a, fa, b, fb]) => { const p0 = end(a, fa, true), p3 = end(b, fb, false), dx = Math.max(40, (p3[0] - p0[0]) * 0.5); return [p0, [p0[0] + dx, p0[1]], [p3[0] - dx, p3[1]], p3] as [number, number][]; });
  c.strokeStyle = IVORY; c.globalAlpha = 0.45; c.lineWidth = 2; c.beginPath();
  for (const [a, b, d, e] of curves) { c.moveTo(a![0], a![1]); c.bezierCurveTo(b![0], b![1], d![0], d![1], e![0], e![1]); }
  c.stroke(); c.globalAlpha = 1;
  for (const n of NODES) {
    const [x, y] = P(n.x, n.y), bw = n.w * k, bh = n.h * k, fs = Math.max(9, Math.min(15, bw / (n.title.length * 0.64)));
    c.fillStyle = PANEL; c.fillRect(x, y, bw, bh);
    c.fillStyle = GRAPHITE; c.fillRect(x, y, bw, fs * 2.1);
    c.strokeStyle = LINE; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, bw - 1, bh - 1);
    c.font = `600 ${fs}px ${MONO}`; c.fillStyle = IVORY; c.textBaseline = 'middle'; c.fillText(n.title, x + fs * 0.6, y + fs * 1.05);
    c.font = `500 ${Math.max(9, fs * 0.85)}px ${MONO}`; c.fillStyle = ASH;
    n.lines.forEach((l, i) => c.fillText(l, x + fs * 0.6, y + fs * (3.3 + i * 1.6), bw - fs * 1.2));
    if (n.title === 'KSampler') { c.fillStyle = LINE; c.fillRect(x + fs * 0.6, y + bh - fs * 1.4, bw - fs * 1.2, 4); c.fillStyle = EMBER; c.fillRect(x + fs * 0.6, y + bh - fs * 1.4, (bw - fs * 1.2) * clamp01(p * 1.25), 4); }
    if (n.title === 'Save Image') {
      const ix = x + fs * 0.6, iy = y + fs * 2.8, iw = bw - fs * 1.2, ih = bh - fs * 3.4, q = clamp01((p - 0.55) / 0.35);
      c.strokeStyle = LINE; c.strokeRect(ix, iy, iw, ih);
      if (q > 0) { c.globalAlpha = q; c.strokeStyle = IVORY; c.beginPath(); c.moveTo(ix + 4, iy + ih * 0.8); c.lineTo(ix + iw * 0.45, iy + ih * 0.3); c.lineTo(ix + iw * 0.55, iy + ih * 0.3); c.lineTo(ix + iw - 4, iy + ih * 0.8); c.stroke(); c.fillStyle = EMBER; c.beginPath(); c.arc(ix + iw * 0.78, iy + ih * 0.28, ih * 0.1, 0, TAU); c.fill(); c.globalAlpha = 1; }
    }
  }
  c.textBaseline = 'alphabetic';
  c.fillStyle = CHARCOAL; c.strokeStyle = IVORY; c.lineWidth = 1.5; c.beginPath();
  for (const cv of curves) for (const pt of [cv[0]!, cv[3]!]) { c.moveTo(pt[0] + 4.5, pt[1]); c.arc(pt[0], pt[1], 4.5, 0, TAU); }
  c.fill(); c.stroke();
  c.fillStyle = EMBER; c.beginPath();
  curves.forEach(([a, b, d, e], i) => {
    const t = (s * 1.9 + i * 0.17) % 1, m = 1 - t;
    const x = m * m * m * a![0] + 3 * m * m * t * b![0] + 3 * m * t * t * d![0] + t * t * t * e![0];
    const y = m * m * m * a![1] + 3 * m * m * t * b![1] + 3 * m * t * t * d![1] + t * t * t * e![1];
    c.moveTo(x + 4, y); c.arc(x, y, 4, 0, TAU);
  });
  c.fill();
};

/* ---------- 10 Higgsfield: a camera move orbiting a subject ---------- */
const BOXES: [number, number, number, number, number, number][] = [[-0.8, 0, -0.8, 0.8, 0.28, 0.8], [-0.34, 0.28, -0.26, 0.34, 1.5, 0.26], [-0.2, 1.5, -0.2, 0.2, 1.92, 0.2]];
const drawCamera: Draw = (c, w, h, p, s) => {
  const U = Math.min(w, h), f = U * (w < h ? 0.92 : 1.15), H = 3.4, D = 6.6, ty = 0.75, a = Math.atan((H - ty) / D), ca = Math.cos(a), sa = Math.sin(a);
  const yaw = 0.55 + s * 0.2, cyw = Math.cos(yaw), syw = Math.sin(yaw);
  const P = (x: number, y: number, z: number): [number, number] => {
    const X = x * cyw - z * syw, Z = x * syw + z * cyw;
    const ry = y - H, rz = Z + D, Yc = ry * ca + rz * sa, Zc = -ry * sa + rz * ca;
    return [w / 2 + (X * f) / Zc, h * 0.5 - (Yc * f) / Zc];
  };
  const line = (a3: number[], b3: number[]) => { const A = P(a3[0]!, a3[1]!, a3[2]!), B = P(b3[0]!, b3[1]!, b3[2]!); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); };
  c.strokeStyle = LINE; c.lineWidth = 1; c.beginPath();
  for (let g = -4; g <= 4; g++) { line([g, 0, -4], [g, 0, 4]); line([-4, 0, g], [4, 0, g]); }
  c.stroke();
  c.strokeStyle = IVORY; c.lineWidth = 1.4; c.beginPath();
  for (const [x0, y0, z0, x1, y1, z1] of BOXES) {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
    for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]] as const) line(v[i]!, v[j]!);
  }
  c.stroke();
  // The path, dashed, and the camera on it.
  const rad = 2.5, cyc = 1.35, th = -2.6 + easeOut(p) * 1.8;
  c.setLineDash([7, 7]); c.strokeStyle = EMBER; c.globalAlpha = 0.6; c.beginPath();
  for (let k = 0; k <= 64; k++) { const t = (k / 64) * TAU, pt = P(Math.cos(t) * rad, cyc, Math.sin(t) * rad); if (k === 0) c.moveTo(pt[0], pt[1]); else c.lineTo(pt[0], pt[1]); }
  c.stroke();
  const pos = [Math.cos(th) * rad, cyc, Math.sin(th) * rad], tgt = [0, 1.05, 0];
  const fx = tgt[0]! - pos[0]!, fy = tgt[1]! - pos[1]!, fz = tgt[2]! - pos[2]!, fl = Math.hypot(fx, fy, fz);
  const fwd = [fx / fl, fy / fl, fz / fl], rl = Math.hypot(fwd[2]!, fwd[0]!), right = [-fwd[2]! / rl, 0, fwd[0]! / rl];
  const up = [right[1]! * fwd[2]! - right[2]! * fwd[1]!, right[2]! * fwd[0]! - right[0]! * fwd[2]!, right[0]! * fwd[1]! - right[1]! * fwd[0]!];
  c.strokeStyle = IVORY; c.globalAlpha = 0.4; c.beginPath(); line(pos, tgt); c.stroke();
  c.setLineDash([]); c.globalAlpha = 1;
  const at = (d: number, r: number, u: number) => [0, 1, 2].map((i) => pos[i]! + fwd[i]! * d + right[i]! * r + up[i]! * u);
  const cs = [at(0.6, -0.32, -0.21), at(0.6, 0.32, -0.21), at(0.6, 0.32, 0.21), at(0.6, -0.32, 0.21)];
  c.strokeStyle = IVORY; c.lineWidth = 1.5; c.beginPath();
  for (let i = 0; i < 4; i++) { line(pos, cs[i]!); line(cs[i]!, cs[(i + 1) % 4]!); }
  const back = [at(-0.32, -0.16, -0.14), at(-0.32, 0.16, -0.14), at(-0.32, 0.16, 0.14), at(-0.32, -0.16, 0.14)];
  for (let i = 0; i < 4; i++) { line(back[i]!, back[(i + 1) % 4]!); line(back[i]!, pos); }
  c.stroke();
  const [px, py] = P(pos[0]!, pos[1]!, pos[2]!);
  c.fillStyle = EMBER; c.beginPath(); c.arc(px, py, 4.5, 0, TAU); c.fill();
  const ls = Math.round(Math.max(11, Math.min(14, U / 60)));
  c.font = `500 ${ls}px ${MONO}`; c.fillStyle = ASH; c.fillText('orbit  35mm', px + 12, py - 12);
};

/* ---------- 11 AI backend: embeddings in clusters, a query and its neighbours ---------- */
const EMB = lazy(() => {
  const r = rng(29), centres = [[-0.55, 0.3, 0.2], [0.5, 0.42, -0.3], [0.2, -0.45, 0.45], [-0.3, -0.35, -0.5]], pts: number[] = [];
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(TAU * r());
  for (const cc of centres) for (let i = 0; i < 140; i++) pts.push(cc[0]! + gauss() * 0.12, cc[1]! + gauss() * 0.12, cc[2]! + gauss() * 0.12);
  const q = [0.26, -0.38, 0.38], n = pts.length / 3;
  const near = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.hypot(pts[a * 3]! - q[0]!, pts[a * 3 + 1]! - q[1]!, pts[a * 3 + 2]! - q[2]!) - Math.hypot(pts[b * 3]! - q[0]!, pts[b * 3 + 1]! - q[1]!, pts[b * 3 + 2]! - q[2]!)).slice(0, 8);
  return { pts: Float32Array.from(pts), n, q, near, out: new Float32Array(n * 3) };
});
const drawEmbeddings: Draw = (c, w, h, p, s) => {
  const { pts, n, q, near, out } = EMB();
  const U = Math.min(w, h), wide = w > 760, cx = w * (wide ? 0.58 : 0.5), cy = h * 0.47, S = U * 0.46 * (1 + 0.06 * p);
  const ry = s * 0.85 + 0.3, cY = Math.cos(ry), sY = Math.sin(ry), cX = Math.cos(0.42), sX = Math.sin(0.42);
  const proj = (x: number, y: number, z: number, o: Float32Array, i: number) => {
    const X = x * cY + z * sY, Z = -x * sY + z * cY, Y2 = y * cX - Z * sX, Z2 = y * sX + Z * cX, k = 3 / (3 - Z2);
    o[i] = cx + X * S * k; o[i + 1] = cy - Y2 * S * k; o[i + 2] = Z2;
  };
  for (let i = 0; i < n; i++) proj(pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!, out, i * 3);
  const Q = new Float32Array(3); proj(q[0]!, q[1]!, q[2]!, Q, 0);
  const ax = new Float32Array(12); proj(0, 0, 0, ax, 0); proj(0.9, 0, 0, ax, 3); proj(0, 0.9, 0, ax, 6); proj(0, 0, 0.9, ax, 9);
  c.strokeStyle = LINE; c.lineWidth = 1; c.beginPath();
  for (let k = 3; k < 12; k += 3) { c.moveTo(ax[0]!, ax[1]!); c.lineTo(ax[k]!, ax[k + 1]!); }
  c.stroke();
  for (const front of [false, true]) {
    c.fillStyle = IVORY; c.globalAlpha = front ? 0.9 : 0.35; c.beginPath();
    const sz = front ? 3.2 : 2.2;
    for (let i = 0; i < n; i++) if ((out[i * 3 + 2]! > 0) === front) c.rect(out[i * 3]! - sz / 2, out[i * 3 + 1]! - sz / 2, sz, sz);
    c.fill();
  }
  c.globalAlpha = 1; c.strokeStyle = EMBER; c.lineWidth = 1.4; c.beginPath();
  const shown = Math.ceil(near.length * clamp01(p * 1.5));
  for (let k = 0; k < shown; k++) { const i = near[k]!; c.moveTo(Q[0]!, Q[1]!); c.lineTo(out[i * 3]!, out[i * 3 + 1]!); }
  c.stroke();
  c.fillStyle = EMBER; c.fillRect(Q[0]! - 4, Q[1]! - 4, 8, 8);
  c.beginPath(); c.arc(Q[0]!, Q[1]!, 11 + 3 * Math.sin(s * 14), 0, TAU); c.stroke();
  const ls = Math.round(Math.max(11, Math.min(14, U / 60)));
  c.font = `500 ${ls}px ${MONO}`; c.fillStyle = IVORY; c.fillText(`top-k ${shown}`, Q[0]! + 16, Q[1]! - 10);
  if (wide) {
    const vec = ['query', '[ 0.12, -0.48,', '  0.91,  0.07,', ' -0.33,  0.64,', '  0.05, -0.21 ]', '', 'dim  1536', 'index  hnsw'];
    vec.forEach((l, i) => { c.fillStyle = i === 0 ? IVORY : ASH; c.fillText(l, w * 0.07, h * 0.3 + i * ls * 1.8); });
  }
};

/* ---------- 12 Motion design: an easing curve, keyframes and the move it makes ---------- */
const B = [[0, 0], [0.16, 1], [0.3, 1], [1, 1]] as const;
const bez = (u: number, i: 0 | 1) => { const m = 1 - u; return m * m * m * B[0][i] + 3 * m * m * u * B[1][i] + 3 * m * u * u * B[2][i] + u * u * u * B[3][i]; };
const drawEase: Draw = (c, w, h, p, s) => {
  const U = Math.min(w, h), wide = w > 700, G = U * (wide ? 0.46 : 0.6);
  const gx = wide ? w * 0.47 - G : w / 2 - G / 2, gy = h * (wide ? 0.47 : 0.4) - G / 2;
  const X = (x: number) => gx + x * G, Y = (y: number) => gy + G - y * G;
  c.strokeStyle = LINE; c.lineWidth = 1; c.beginPath();
  for (let k = 0; k <= 4; k++) { c.moveTo(X(k / 4), Y(0)); c.lineTo(X(k / 4), Y(1)); c.moveTo(X(0), Y(k / 4)); c.lineTo(X(1), Y(k / 4)); }
  c.stroke();
  c.strokeStyle = ASH; c.beginPath(); c.moveTo(X(B[0][0]), Y(B[0][1])); c.lineTo(X(B[1][0]), Y(B[1][1])); c.moveTo(X(B[3][0]), Y(B[3][1])); c.lineTo(X(B[2][0]), Y(B[2][1])); c.stroke();
  const m = Math.max(1, Math.floor(64 * clamp01(p * 1.5)));
  c.strokeStyle = EMBER; c.lineWidth = 2.5; c.beginPath(); c.moveTo(X(0), Y(0));
  for (let k = 1; k <= m; k++) { const u = k / 64; c.lineTo(X(bez(u, 0)), Y(bez(u, 1))); }
  c.stroke();
  c.fillStyle = EMBER; for (const [x, y] of [B[1], B[2]]) c.fillRect(X(x) - 4, Y(y) - 4, 8, 8);
  c.fillStyle = IVORY; for (const [x, y] of [B[0], B[3]]) c.fillRect(X(x) - 4, Y(y) - 4, 8, 8);
  const u = (s * 1.35) % 1, dx = X(bez(u, 0)), dy = Y(bez(u, 1));
  c.setLineDash([3, 5]); c.strokeStyle = LINE; c.lineWidth = 1; c.beginPath(); c.moveTo(dx, dy); c.lineTo(dx, Y(0)); c.moveTo(dx, dy); c.lineTo(X(0), dy); c.stroke(); c.setLineDash([]);
  c.fillStyle = IVORY; c.beginPath(); c.arc(dx, dy, 5, 0, TAU); c.fill();
  // The move itself: a square travelling with the ease, trailing ghosts.
  const tx0 = wide ? X(1) + U * 0.1 : X(0), tx1 = wide ? Math.min(w - 40, tx0 + U * 0.42) : X(1), ty = wide ? Y(0.5) : Y(0) + U * 0.16, sq = Math.max(16, U * 0.03);
  c.strokeStyle = LINE; c.beginPath(); c.moveTo(tx0, ty); c.lineTo(tx1, ty); c.stroke();
  c.strokeStyle = IVORY; c.lineWidth = 1;
  for (let g = 5; g >= 1; g--) { const ug = Math.max(0, u - g * 0.04), x = tx0 + (tx1 - tx0) * bez(ug, 1); c.globalAlpha = 0.5 / g; c.strokeRect(x - sq / 2, ty - sq / 2, sq, sq); }
  c.globalAlpha = 1; c.fillStyle = IVORY; c.fillRect(tx0 + (tx1 - tx0) * bez(u, 1) - sq / 2, ty - sq / 2, sq, sq);
  // Keyframes.
  const ky = Y(0) + (wide ? U * 0.08 : U * 0.27);
  c.strokeStyle = LINE; c.beginPath(); c.moveTo(X(0), ky); c.lineTo(X(1), ky); c.stroke();
  for (const [k, col] of [[0, EMBER], [0.35, IVORY], [1, EMBER]] as const) { c.fillStyle = col; c.save(); c.translate(X(k), ky); c.rotate(Math.PI / 4); c.fillRect(-5, -5, 10, 10); c.restore(); }
  const ls = Math.round(Math.max(11, Math.min(14, U / 60)));
  c.font = `500 ${ls}px ${MONO}`; c.fillStyle = ASH; c.fillText('cubic-bezier(0.16, 1, 0.3, 1)', X(0), ky + ls * 2);
};

/* ---------- 13 Frontend: code streaming past (pre-rendered once, then scrolled) ---------- */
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
type CodeArt = { img: HTMLCanvasElement; hex: HTMLCanvasElement | null; fs: number; lh: number; rows: number; ends: number[]; imgW: number; lines: number; dpr: number };
let codeArt: CodeArt | null = null;
function prepareCode(w: number, h: number, dpr: number) {
  const fs = Math.max(12, Math.min(19, w / 50)), lh = fs * 1.6, rows = Math.ceil(h / lh) + 1, lines = rows + 12;
  const x0 = Math.max(18, w * 0.07), font = `500 ${fs}px ${MONO}`;
  const img = document.createElement('canvas'), ends: number[] = [];
  const probe = img.getContext('2d')!; probe.font = font;
  const imgW = Math.min(w, x0 + fs * 3 + Math.max(...CODE.map((l) => probe.measureText(l).width)) + fs * 2);
  img.width = Math.ceil(imgW * dpr); img.height = Math.ceil(lines * lh * dpr);
  const g = img.getContext('2d')!;
  g.scale(dpr, dpr); g.font = font; g.textBaseline = 'middle';
  for (let row = 0; row < lines; row++) {
    const y = row * lh + lh / 2, line = CODE[row % CODE.length]!;
    g.fillStyle = ASH; g.fillText(String(row + 1).padStart(3, ' '), x0, y);
    let x = x0 + fs * 3;
    for (const tok of line.split(/(\s+|[(){}[\],.:;])/)) {
      if (!tok) continue;
      g.fillStyle = KEYWORDS.test(tok) ? EMBER : /^['"]/.test(tok) ? ASH : IVORY;
      g.fillText(tok, x, y); x += g.measureText(tok).width;
    }
    ends.push(x);
  }
  let hex: HTMLCanvasElement | null = null;
  if (w > 700) {
    hex = document.createElement('canvas');
    hex.width = Math.ceil(w * 0.26 * dpr); hex.height = Math.ceil(lines * lh * dpr);
    const hg = hex.getContext('2d')!, r = rng(91);
    hg.scale(dpr, dpr); hg.font = font; hg.textBaseline = 'middle'; hg.fillStyle = '#3a3b3e';
    for (let row = 0; row < lines; row++) {
      let s = '';
      for (let k = 0; k < 4; k++) s += Math.floor(r() * 65535).toString(16).padStart(4, '0') + ' ';
      hg.fillText(s, 0, row * lh + lh / 2);
    }
  }
  codeArt = { img, hex, fs, lh, rows, ends, imgW, lines, dpr };
}
const drawCode: Draw = (c, w, h, _p, s) => {
  const a = codeArt;
  if (!a) return;
  const { lh, rows, fs } = a, scroll = Math.min(s * lh * 13, (a.lines - rows) * lh), first = Math.floor(scroll / lh), off = scroll % lh, active = Math.floor(rows * 0.55);
  c.fillStyle = PANEL; c.fillRect(0, active * lh - off, w, lh);
  c.fillStyle = EMBER; c.fillRect(0, active * lh - off, 3, lh);
  // Copy only the visible slice of the pre-rendered strips.
  const vis = Math.min(h, a.lines * lh - scroll);
  c.drawImage(a.img, 0, scroll * a.dpr, a.img.width, vis * a.dpr, 0, 0, a.imgW, vis);
  if (a.hex) { const top = 10 * lh - scroll; c.drawImage(a.hex, 0, top * a.dpr, a.hex.width, Math.min(h, a.lines * lh - top) * a.dpr, w * 0.72, 0, w * 0.26, Math.min(h, a.lines * lh - top)); }
  if (Math.floor(s * 8) % 2 === 0) { const end = a.ends[first + active] ?? 0; c.fillStyle = EMBER; c.fillRect(end + 4, active * lh - off + lh / 2 - fs * 0.6, fs * 0.6, fs * 1.2); }
  // Fade the stream out at the top and, deeper, at the bottom, so the HUD and title stay clear.
  const deep = Math.max(150, Math.min(260, h * 0.24));
  for (const [y0, y1, band] of [[0, 64, 0.45], [h, h - deep, 0.6]] as const) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, CHARCOAL); g.addColorStop(band, CHARCOAL); g.addColorStop(1, 'rgba(16,16,16,0)');
    c.fillStyle = g; c.fillRect(0, Math.min(y0, y1), w, Math.abs(y1 - y0));
  }
};

/* ---------- 14 Radar: a sweep finding what is emerging ---------- */
const BLIPS = lazy(() => {
  const r = rng(41), labels = ['WebGPU', 'splats', 'on-device', 'spatial', 'robotics', 'NPU', 'WASM', 'world models', 'haptics', 'neural render', 'edge'];
  return labels.map((label, i) => ({ a: (i / labels.length) * TAU + r() * 0.35, d: i % 2 ? 0.35 + 0.25 * r() : 0.65 + 0.27 * r(), label }));
});
const drawRadar: Draw = (c, w, h, p, s) => {
  const U = Math.min(w, h), cx = w / 2, cy = h * 0.48, R = U * 0.37 * (1 + 0.04 * p), a = s * 3.6 + 0.8;
  c.strokeStyle = LINE; c.lineWidth = 1; c.beginPath();
  for (let k = 1; k <= 4; k++) { c.moveTo(cx + (R * k) / 4, cy); c.arc(cx, cy, (R * k) / 4, 0, TAU); }
  c.moveTo(cx - R, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy - R); c.lineTo(cx, cy + R);
  for (let k = 0; k < 72; k++) { const t = (k / 72) * TAU, l = k % 6 === 0 ? 12 : 5; c.moveTo(cx + Math.cos(t) * R, cy + Math.sin(t) * R); c.lineTo(cx + Math.cos(t) * (R + l), cy + Math.sin(t) * (R + l)); }
  c.stroke();
  c.fillStyle = EMBER;
  for (let k = 0; k < 12; k++) {
    c.globalAlpha = 0.24 * (1 - k / 12);
    c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, a - (k + 1) * 0.06, a - k * 0.06); c.closePath(); c.fill();
  }
  c.globalAlpha = 1; c.strokeStyle = EMBER; c.lineWidth = 2;
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); c.stroke();
  const ls = Math.round(Math.max(11, Math.min(14, U / 58)));
  c.font = `500 ${ls}px ${MONO}`; c.textBaseline = 'middle';
  for (const b of BLIPS()) {
    const since = (((a - b.a) % TAU) + TAU) % TAU, v = Math.max(0, 1 - since / (TAU * 0.85));
    if (v < 0.03) continue;
    const x = cx + Math.cos(b.a) * b.d * R, y = cy + Math.sin(b.a) * b.d * R;
    c.globalAlpha = v; c.fillStyle = IVORY; c.fillRect(x - 2.5, y - 2.5, 5, 5);
    if (since < 0.5) { c.globalAlpha = 1 - since * 2; c.strokeStyle = EMBER; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 6 + since * 24, 0, TAU); c.stroke(); }
    if (v > 0.45) { c.globalAlpha = v; c.fillText(b.label, x + 10, y - 9); }
  }
  c.globalAlpha = 1; c.fillStyle = ASH; c.textBaseline = 'alphabetic';
  c.fillText(`bearing ${String(Math.round(((a * 180) / Math.PI) % 360)).padStart(3, '0')}°`, cx - R, cy + R + ls * 2.4);
};

/* ---------- 15 Sources: a wireframe globe, links arcing between sources ---------- */
const ARCS = lazy(() => {
  const r = rng(11), out: { a: [number, number]; b: [number, number]; d: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const lat = (r() - 0.5) * 2, lon = r() * TAU;
    out.push({ a: [lat, lon], b: [Math.max(-1.2, Math.min(1.2, lat + (r() - 0.5) * 1.4)), lon + 0.5 + r() * 1.1], d: r() * 0.4 });
  }
  return out;
});
const drawOrbit: Draw = (c, w, h, p, s) => {
  const R = Math.min(w, h) * 0.34 * (1.24 - 0.24 * p), cx = w / 2, cy = h * 0.5, rot = s * 1.2 + 0.6, tilt = 0.38;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const proj = (lat: number, lon: number, alt = 1): [number, number, number] => {
    const x = Math.cos(lat) * Math.sin(lon + rot), y = Math.sin(lat), z = Math.cos(lat) * Math.cos(lon + rot);
    return [cx + x * R * alt, cy - (y * ct - z * st) * R * alt, y * st + z * ct];
  };
  const front = new Path2D(), back = new Path2D();
  const seg = (a: [number, number, number], b: [number, number, number]) => { const path = a[2] > 0 && b[2] > 0 ? front : back; path.moveTo(a[0], a[1]); path.lineTo(b[0], b[1]); };
  for (let lat = -60; lat <= 60; lat += 30) {
    let prev = proj((lat * Math.PI) / 180, 0);
    for (let k = 1; k <= 48; k++) { const nx = proj((lat * Math.PI) / 180, (k / 48) * TAU); seg(prev, nx); prev = nx; }
  }
  for (let m = 0; m < 12; m++) {
    let prev = proj(-Math.PI / 2, (m / 12) * TAU);
    for (let k = 1; k <= 24; k++) { const nx = proj(-Math.PI / 2 + (k / 24) * Math.PI, (m / 12) * TAU); seg(prev, nx); prev = nx; }
  }
  c.strokeStyle = IVORY; c.lineWidth = 1;
  c.globalAlpha = 0.14; c.stroke(back); c.globalAlpha = 0.85; c.stroke(front);
  c.globalAlpha = 0.6; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.stroke();
  c.globalAlpha = 1; c.strokeStyle = EMBER; c.lineWidth = 1.8; c.beginPath();
  const dotsFront = new Path2D(), dotsBack = new Path2D();
  for (const a of ARCS()) {
    const q = clamp01((p * 1.35 - a.d) / 0.6);
    if (q <= 0) continue;
    for (let k = 0; k <= 30; k++) {
      const u = (k / 30) * q, pt = proj(a.a[0] + (a.b[0] - a.a[0]) * u, a.a[1] + (a.b[1] - a.a[1]) * u, 1 + 0.28 * Math.sin(Math.PI * u));
      if (k === 0) c.moveTo(pt[0], pt[1]); else c.lineTo(pt[0], pt[1]);
    }
    const sp = proj(a.a[0], a.a[1]), d = sp[2] > 0 ? dotsFront : dotsBack;
    d.moveTo(sp[0] + 2.8, sp[1]); d.arc(sp[0], sp[1], 2.8, 0, TAU);
  }
  c.stroke();
  c.fillStyle = IVORY; c.fill(dotsFront); c.globalAlpha = 0.3; c.fill(dotsBack); c.globalAlpha = 1;
};

type Shot = { title: string; vol: string; label: string; dur: number; draw: Draw };
const DRAWS: Draw[] = [drawMesh, drawTerrain, drawTokens, drawAgents, drawSilicon, drawTimeline, drawDiffusion, drawFilm, drawNodes, drawCamera, drawEmbeddings, drawEase, drawCode, drawRadar];
/** Seconds per shot: the cuts quicken towards the end, then the last shot holds. Never below 0.36 s. */
const DURS = [0.6, 0.56, 0.52, 0.5, 0.47, 0.45, 0.43, 0.41, 0.4, 0.39, 0.38, 0.37, 0.36, 0.36, 0.66];
export const SHOTS: Shot[] = [
  ...CATEGORIES.map((cat, i) => ({ title: cat.short.toUpperCase().replace('LLMS', 'LLMs'), vol: String(cat.num).padStart(2, '0'), label: cat.name, dur: DURS[i]!, draw: DRAWS[i]! })),
  { title: 'SOURCES', vol: '', label: 'Primary sources, worldwide', dur: DURS[14]!, draw: drawOrbit },
];
const STARTS: number[] = [];
SHOTS.forEach((_, i) => STARTS.push(i === 0 ? 0 : STARTS[i - 1]! + SHOTS[i - 1]!.dur));
export const SHOTS_TOTAL = STARTS[STARTS.length - 1]! + SHOTS[SHOTS.length - 1]!.dur;

const timecode = (ms: number) => {
  const f = Math.floor((ms / 1000) * 24);
  return `00:${String(Math.floor(f / 24)).padStart(2, '0')}:${String(f % 24).padStart(2, '0')}`;
};

const dateLine = () => new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

export function Opening() {
  const [play] = useState(() => openingPhase.value === 'shots');
  const [done, setDone] = useState(!play);
  const rootRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wordRef = useRef<HTMLDivElement>(null);
  const finishRef = useRef<() => void>(() => { openingPhase.value = 'done'; setDone(true); });

  useEffect(() => {
    if (!play) return;
    const root = rootRef.current!, canvas = canvasRef.current!, word = wordRef.current!;
    const c = canvas.getContext('2d', { alpha: false });
    if (!c) { openingPhase.value = 'done'; setDone(true); return; }
    const q = <T extends Element>(sel: string) => root.querySelector(sel) as T;
    const count = q<HTMLElement>('.opening-count'), tc = q<HTMLElement>('.opening-tc'), title = q<HTMLElement>('.opening-title');
    const vol = q<HTMLElement>('.opening-vol'), name = q<HTMLElement>('.opening-name'), label = q<HTMLElement>('.opening-label');
    const letters = [...word.children] as HTMLElement[], rule = q<HTMLElement>('.opening-rule');
    let w = 0, h = 0, dpr = 1, maxDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, maxDpr); w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      prepareCode(w, h, dpr);
    };
    resize();

    let shot = -1, t0 = 0, last = 0, frames = 0, avg = 0, lastTc = 0, drawing = true, ended = false, waitTimer = 0;
    // Warm-up: the first cut waits until the page has settled (start-up work done, fonts
    // ready), at most 1.2 s, so it does not stutter. Each shot is drawn once, unseen, first.
    let started = false, warmed = false, settle = 0, fontsOk = false;
    const born = performance.now();
    void (document.fonts?.load(`500 16px ${MONO}`) ?? Promise.resolve()).then(() => { fontsOk = true; }, () => { fontsOk = true; });
    const warm = () => {
      const t = performance.now();
      for (const sh of SHOTS) { c.setTransform(dpr, 0, 0, dpr, 0, 0); sh.draw(c, w, h, 0.5, 0.3); c.globalAlpha = 1; c.setLineDash([]); c.textAlign = 'start'; c.textBaseline = 'alphabetic'; }
      // A slow device draws at its CSS resolution from the first cut.
      if ((performance.now() - t) / SHOTS.length > 14 && maxDpr > 1) { maxDpr = 1; resize(); }
      c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = CHARCOAL; c.fillRect(0, 0, canvas.width, canvas.height);
    };
    let tl: gsap.core.Timeline | null = null, hidden: HTMLElement | null = null;
    const showTarget = () => { if (hidden) { hidden.style.visibility = ''; hidden = null; } };

    const enterShot = (i: number) => {
      shot = i;
      const sh = SHOTS[i]!;
      root.dataset.shot = String(i + 1);
      count.textContent = `${String(i + 1).padStart(2, '0')} / ${SHOTS.length}`;
      vol.textContent = sh.vol; name.textContent = sh.title; label.textContent = sh.label;
      gsap.fromTo(title, { yPercent: 26 }, { yPercent: 0, duration: 0.32, ease: 'expo.out', overwrite: true });
    };

    const tick = () => {
      if (!drawing) return;
      let now = performance.now();
      if (!started) {
        if (!warmed) { warmed = true; warm(); last = performance.now(); return; }
        settle = now - last < 24 ? settle + 1 : 0; last = now;
        if (!((settle >= 3 && fontsOk) || now - born > 1200)) return;
        started = true; now = performance.now(); t0 = now; last = 0;
        root.dataset.phase = 'shots'; enterShot(0);
      }
      // Resolution drops once if frames keep slipping (the first frames warm up and do not count).
      if (last) {
        frames++;
        if (frames > 6) {
          avg = avg ? avg * 0.8 + (now - last) * 0.2 : now - last;
          if (avg > 25 && maxDpr > 1) { maxDpr = 1; resize(); }
        }
      }
      last = now;
      const el = (now - t0) / 1000;
      if (el >= SHOTS_TOTAL) { endShots(); return; }
      let i = Math.max(0, shot);
      while (i < SHOTS.length - 1 && el >= STARTS[i + 1]!) i++;
      if (i !== shot) enterShot(i);
      const s = el - STARTS[i]!, sh = SHOTS[i]!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.globalAlpha = 1; c.fillStyle = CHARCOAL; c.fillRect(0, 0, w, h);
      // The cut: a short punch-in from 8.5% larger.
      const k = s < PUNCH ? (1 - s / PUNCH) ** 2 : 0, sc = 1 + 0.085 * k;
      c.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (w / 2) * (1 - sc), dpr * (h / 2) * (1 - sc));
      sh.draw(c, w, h, clamp01(s / sh.dur), s);
      c.globalAlpha = 1; c.setLineDash([]); c.textAlign = 'start'; c.textBaseline = 'alphabetic';
      // A splice mark for the first frames of each shot.
      if (s < 0.05 && i > 0) { c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = EMBER; c.fillRect(Math.round(w * (0.18 + ((i * 0.37) % 0.64))), 0, 1.5, h); }
      if (now - lastTc > 80) { tc.textContent = timecode(now - t0); lastTc = now; }
    };

    const finish = () => {
      if (ended) return;
      ended = true; drawing = false; clearTimeout(waitTimer); tl?.kill(); showTarget();
      openingPhase.value = 'done';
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
      const r = target.getBoundingClientRect(), spans = [...target.children] as HTMLElement[];
      if (route.value.name !== 'today' || spans.length !== letters.length || r.width < 40 || r.bottom < 0 || r.top > window.innerHeight) { finish(); return; }
      root.dataset.phase = 'land'; openingPhase.value = 'land';
      // Each letter flies to its own letter on the masthead: transforms only.
      const moves = letters.map((el, i) => {
        const a = el.getBoundingClientRect(), b = spans[i]!.getBoundingClientRect();
        return { el, x: b.left - a.left, y: b.top - a.top, scale: b.height / Math.max(1, a.height) };
      });
      hidden = target; target.style.visibility = 'hidden';
      tl = gsap.timeline({ onComplete: () => { ended = true; showTarget(); openingPhase.value = 'done'; setDone(true); } })
        .to([q('.opening-hud'), rule, q('.opening-skip'), q('.opening-date'), q('.opening-wait')], { opacity: 0, duration: 0.2 }, 0)
        .to(bgRef.current, { opacity: 0, duration: 0.55, ease: 'power1.inOut' }, 0.32);
      moves.forEach((m, i) => {
        gsap.set(m.el, { transformOrigin: '0 0' });
        tl!.to(m.el, { x: m.x, y: m.y, scale: m.scale, duration: 0.82, ease: 'expo.inOut' }, i * 0.03);
      });
    };

    const endShots = () => {
      drawing = false;
      c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = CHARCOAL; c.fillRect(0, 0, canvas.width, canvas.height);
      root.dataset.phase = 'word'; openingPhase.value = 'word';
      // RELAY cuts in letter by letter, then the rule draws; the pages mount while the word holds.
      const t = gsap.timeline();
      letters.forEach((l, i) => {
        t.set(l, { opacity: 1, yPercent: 34 }, 0.06 + i * 0.075);
        t.to(l, { yPercent: 0, duration: 0.45, ease: 'expo.out' }, 0.06 + i * 0.075);
      });
      t.to(rule, { scaleX: 1, duration: 0.42, ease: 'expo.inOut' }, 0.42);
      t.call(() => { if (!ended) openingPhase.value = 'mount'; }, [], 0.92);
      t.call(land, [], 1.45);
      tl = t;
    };

    const mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.set(letters, { opacity: 0, yPercent: 34 });
      gsap.set(rule, { scaleX: 0 });
      c.fillStyle = CHARCOAL; c.fillRect(0, 0, canvas.width, canvas.height);
      gsap.ticker.add(tick);
    });
    mm.add('(prefers-reduced-motion: reduce)', () => finish());

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(); };
    const onHide = () => { if (document.hidden) finish(); };
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onHide);
    const unsub = openingOff.subscribe((off) => { if (off) finish(); });
    return () => {
      gsap.ticker.remove(tick); mm.revert(); tl?.kill(); clearTimeout(waitTimer); unsub(); showTarget();
      window.removeEventListener('resize', resize); window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
      if (openingPhase.value !== 'done') openingPhase.value = 'done';
      codeArt = null;
    };
  }, []);

  if (done) return null;
  const first = SHOTS[0]!;
  return (
    <div class="opening" ref={rootRef} data-shot="0" data-phase="ready" onPointerDown={() => finishRef.current()}>
      <div class="opening-bg" ref={bgRef}><canvas class="opening-canvas" ref={canvasRef} aria-hidden="true" /></div>
      <div class="opening-hud" aria-hidden="true">
        <span class="opening-corner tl" /><span class="opening-corner tr" /><span class="opening-corner bl" /><span class="opening-corner br" />
        <span class="opening-brand">RELAY</span>
        <span class="opening-meta"><span class="opening-count">{`01 / ${SHOTS.length}`}</span> <span class="opening-tc">00:00:00</span></span>
        <span class="opening-title"><span class="opening-vol">{first.vol}</span><span class="opening-name">{first.title}</span></span>
        <span class="opening-label">{first.label}</span>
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
