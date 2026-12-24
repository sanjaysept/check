// The cover's globe: one cloud of points that cuts from the Earth to nine other
// domains (a cyclone, the sea, a skyline, a ringed planet, DNA, a brain, gears, a
// market, scripts of the world) and back. All movement happens in the vertex shader,
// so a cut costs one buffer upload and every frame after it is a single draw or two.
// Rendering stops when the stage is off screen, the page is hidden, or it is paused.
import {
  BufferAttribute, BufferGeometry, Color, LineSegments, PerspectiveCamera, Points, Scene, ShaderMaterial, WebGLRenderer,
} from 'three';
import { isLand } from './land.ts';

const TAU = Math.PI * 2;
/** Points in the cloud. */
const N = 4600;

/** How a scene moves; the same numbers are switched on in the shader. */
const SPIN = 0, SEA = 1, STORM = 2, GEARS = 3, PULSE = 4, BARS = 5, ORBIT = 6;

interface Shot {
  /** x, y, z and tone per point: tone > 0 is ivory at that strength, < 0 ember. */
  pts: Float32Array;
  /** Motion data and point size (w) per point. */
  aux: Float32Array;
  lines: { pos: Float32Array; aux: Float32Array; count: number };
  mode: number;
  /** Radians a second about the scene's own axis. */
  spin: number;
  tilt: number;
  roll: number;
  yaw: number;
  dist: number;
  /** Wide scenes sit across the stage; the others sit to the right of the number. */
  wide: number;
}

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Collects points and lines for a scene, then fits the points to exactly N. */
class Build {
  p: number[] = []; a: number[] = [];
  lp: number[] = []; la: number[] = [];
  constructor(private r: () => number) {}
  pt(x: number, y: number, z: number, tone = 0.8, size = 1, a = 0, b = 0, c = 0) { this.p.push(x, y, z, tone); this.a.push(a, b, c, size); }
  ln(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, tone = 0.35, a1: number[] = [0, 0, 0], a2: number[] = a1) {
    this.lp.push(x1, y1, z1, tone, x2, y2, z2, tone);
    this.la.push(a1[0]!, a1[1]!, a1[2]!, 1, a2[0]!, a2[1]!, a2[2]!, 1);
  }
  done(o: Partial<Omit<Shot, 'pts' | 'aux' | 'lines'>> & { mode: number }): Shot {
    const have = this.p.length / 4;
    const pts = new Float32Array(N * 4), aux = new Float32Array(N * 4);
    // Shuffle, so any point can become any other and cuts never show a pattern.
    const order = Array.from({ length: Math.max(N, have) }, (_, i) => i % Math.max(1, have));
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(this.r() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
    for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) { pts[i * 4 + k] = this.p[order[i]! * 4 + k]!; aux[i * 4 + k] = this.a[order[i]! * 4 + k]!; }
    return { pts, aux, lines: { pos: new Float32Array(this.lp), aux: new Float32Array(this.la), count: this.lp.length / 4 }, spin: 0, tilt: 0, roll: 0, yaw: 0, dist: 4.4, wide: 0, ...o };
  }
}

const sph = (lon: number, lat: number, r = 1): [number, number, number] => {
  const a = (lon * Math.PI) / 180, b = (lat * Math.PI) / 180;
  return [r * Math.cos(b) * Math.sin(a), r * Math.sin(b), r * Math.cos(b) * Math.cos(a)];
};

/* ---------------- the ten scenes ---------------- */

const HUBS: [number, number][] = [[-122, 37], [-74, 41], [-46, -23], [0, 51], [13, 52], [31, 30], [37, -1], [55, 25], [77, 13], [103, 1], [116, 40], [139, 36], [151, -34], [18, -34], [-99, 19], [24, 60]];

function world(r: () => number, sources: number): Shot {
  const b = new Build(r);
  const G = Math.PI * (3 - Math.sqrt(5)), M = 15000;
  for (let i = 0; i < M; i++) {
    const y = 1 - (2 * (i + 0.5)) / M, lat = (Math.asin(y) * 180) / Math.PI, lon = ((((i * G) / TAU) % 1) * 360) - 180;
    if (lat > -78 && isLand(lon, lat)) b.pt(...sph(lon, lat), 0.85, 0.92);
  }
  // Keep the coastlines: thin the land evenly to leave room for the sources.
  const room = N - sources, land = b.p.length / 4;
  if (land > room) {
    const p: number[] = [], a: number[] = [];
    for (let i = 0; i < room; i++) { const j = Math.floor((i * land) / room); p.push(...b.p.slice(j * 4, j * 4 + 4)); a.push(...b.a.slice(j * 4, j * 4 + 4)); }
    b.p = p; b.a = a;
  }
  for (let i = 0; i < sources; i++) {
    const [lon, lat] = HUBS[i % HUBS.length]!;
    b.pt(...sph(lon + (r() - 0.5) * 24, lat + (r() - 0.5) * 16, 1.015), -1, 2.5);
  }
  for (let lat = -60; lat <= 60; lat += 30) for (let k = 0; k < 60; k++) b.ln(...sph(k * 6, lat, 0.997), ...sph(k * 6 + 6, lat, 0.997), -0.42);
  for (let lon = 0; lon < 360; lon += 30) for (let k = 0; k < 28; k++) b.ln(...sph(lon, -84 + k * 6, 0.997), ...sph(lon, -78 + k * 6, 0.997), -0.42);
  // Signals between cities: `a` runs along the arc, `b` is when it fires.
  for (let i = 0; i < 22; i++) {
    const A = sph(...HUBS[i % HUBS.length]!), B = sph(...HUBS[(i * 5 + 3) % HUBS.length]!);
    const dot = A[0] * B[0] + A[1] * B[1] + A[2] * B[2], th = Math.acos(Math.max(-1, Math.min(1, dot)));
    if (th < 0.2) continue;
    const at = (t: number): [number, number, number] => {
      const k1 = Math.sin((1 - t) * th) / Math.sin(th), k2 = Math.sin(t * th) / Math.sin(th), h = 1.01 + 0.34 * (th / Math.PI) * Math.sin(t * Math.PI);
      return [(A[0] * k1 + B[0] * k2) * h, (A[1] * k1 + B[1] * k2) * h, (A[2] * k1 + B[2] * k2) * h];
    };
    const when = i / 22;
    for (let k = 0; k < 28; k++) b.ln(...at(k / 28), ...at((k + 1) / 28), 2, [k / 28 + 0.001, when, 0], [(k + 1) / 28, when, 0]);
  }
  return b.done({ mode: SPIN, spin: 0.26, tilt: 0.32, yaw: -0.9 });
}

function climate(r: () => number): Shot {
  const b = new Build(r);
  for (let i = 0; i < N; i++) {
    // A dense wall round the eye, then bands that wind outward and thin.
    const core = r() < 0.36, rad = core ? 0.16 + 0.34 * Math.pow(r(), 1.3) : 0.34 + 1.08 * Math.pow(r(), 0.8);
    const u = (rad - 0.16) / 1.26, band = i % 4;
    const a = core ? r() * TAU : (band / 4) * TAU - Math.log(rad / 0.16) * 2.7 + (r() + r() - 1) * (0.3 + 0.5 * u);
    const wall = Math.exp(-((rad - 0.21) ** 2) / 0.004);
    const y = 0.24 * wall * r() + (0.12 - 0.16 * u) + 0.05 * (r() - 0.5);
    b.pt(Math.cos(a) * rad, y, Math.sin(a) * rad, wall > 0.45 ? -1 : 0.95 - 0.5 * u, wall > 0.45 ? 1.15 : 0.95 + 0.25 * r());
  }
  for (let q = 0; q < 6; q++) {
    const R = 0.62 + q * 0.24;
    const at = (k: number): [number, number, number] => { const a = (k / 90) * TAU, w = R * (1 + 0.05 * Math.sin(3 * a + q) + 0.03 * Math.sin(5 * a - q * 2)); return [Math.cos(a) * w, -0.1 * w - 0.05, Math.sin(a) * w]; };
    for (let k = 0; k < 90; k++) b.ln(...at(k), ...at(k + 1), q % 2 ? 0.2 : -0.35);
  }
  return b.done({ mode: STORM, tilt: 0.78, roll: -0.14, dist: 4.1 });
}

function oceans(r: () => number): Shot {
  const b = new Build(r);
  const cols = 100, rows = 46;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) b.pt(-3.6 + (7.2 * (i + 0.5 * (j % 2))) / cols, -0.35, -2.9 + (4.5 * j) / rows, 0.75, 1.05);
  for (let j = 0; j < 15; j++) for (let i = 0; i < 90; i++) {
    const z = -2.9 + (4.5 * j) / 15, x = -3.6 + (7.2 * i) / 90;
    b.ln(x, -0.35, z, x + 0.08, -0.35, z, 0.22);
  }
  // A shipping lane.
  for (let i = 0; i < 80; i++) { const at = (k: number): [number, number, number] => [-3.4 + (6.8 * k) / 80, -0.33, -0.2 - 0.9 * Math.sin((k / 80) * 2.4)]; if (i % 4 < 3) b.ln(...at(i), ...at(i + 1), -0.95); }
  return b.done({ mode: SEA, tilt: 0.34, dist: 3.9, wide: 1 });
}

function cities(r: () => number): Shot {
  const b = new Build(r);
  const floor = -0.72;
  const box = (x: number, z: number, w: number, h: number, tall: boolean) => {
    const c: [number, number][] = [[x - w, z - w], [x + w, z - w], [x + w, z + w], [x - w, z + w]];
    for (let k = 0; k < 4; k++) {
      const [ax, az] = c[k]!, [bx, bz] = c[(k + 1) % 4]!;
      b.ln(ax, floor, az, ax, floor + h, az, 0.5); b.ln(ax, floor + h, az, bx, floor + h, bz, tall ? -0.95 : 0.6);
      const floors = Math.max(2, Math.floor(h / 0.062));
      for (let f = 0; f < floors; f++) for (let q = 0; q < 3; q++) {
        if (r() < 0.42) continue;
        const t = (q + 0.7) / 3.4;
        b.pt(ax + (bx - ax) * t, floor + 0.03 + f * 0.062, az + (bz - az) * t, r() < 0.13 ? -1 : 0.4 + 0.5 * r(), 1.05);
      }
    }
  };
  for (let i = -5; i <= 5; i++) for (let j = -4; j <= 4; j++) {
    const d = Math.hypot(i * 0.8, j) / 5;
    if (r() < 0.1 + d * 0.32) continue;
    const h = 0.16 + Math.pow(r(), 1.7) * 1.5 * Math.max(0.12, 1.1 - d * 1.15);
    box(i * 0.29 + (r() - 0.5) * 0.04, j * 0.29 + (r() - 0.5) * 0.04, 0.065 + r() * 0.04, h, h > 0.95);
  }
  for (let k = -6; k <= 6; k++) { const g = k * 0.29 + 0.145; b.ln(-1.8, floor, g, 1.8, floor, g, 0.12); b.ln(g, floor, -1.6, g, floor, 1.6, 0.12); }
  return b.done({ mode: SPIN, spin: 0.22, tilt: 0.36, yaw: 0.5, dist: 4.1, wide: 0.2 });
}

function space(r: () => number): Shot {
  const b = new Build(r);
  const G = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < 1500; i++) {
    const y = 1 - (2 * (i + 0.5)) / 1500, q = Math.sqrt(1 - y * y), band = Math.sin(y * 13 + 0.8 * Math.sin(y * 5));
    b.pt(Math.cos(i * G) * q * 0.56, y * 0.56, Math.sin(i * G) * q * 0.56, band > 0.72 ? -0.9 : 0.42 + 0.4 * Math.max(0, band), 1.05, 0, 0, 0.55);
  }
  for (let i = 0; i < 2350; i++) {
    const R = 0.76 + 0.66 * r(), gap = Math.abs(R - 1.14) < 0.035;
    if (gap) continue;
    const a = r() * TAU;
    b.pt(Math.cos(a) * R, 0, Math.sin(a) * R, R < 0.9 ? 0.4 : 0.85, 0.9, 0, 0, 0.5 / Math.pow(R, 1.5));
  }
  for (let i = 0; i < 420; i++) { const [x, y, z] = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1], l = Math.hypot(x, y, z) || 1, R = 2.1 + 1.4 * r(); b.pt((x / l) * R, (y / l) * R, (z / l) * R, 0.3 + 0.6 * r(), 0.8 + r() * 0.8, 0, 0, 0.01); }
  for (const [R, s, ph] of [[1.62, 0.32, 0.4], [1.9, 0.22, 3.1]] as const) {
    for (let k = 0; k < 110; k++) { const at = (q: number): [number, number, number] => [Math.cos((q / 110) * TAU) * R, 0, Math.sin((q / 110) * TAU) * R]; if (k % 5 < 3) b.ln(...at(k), ...at(k + 1), -0.6); }
    for (let i = 0; i < 90; i++) { const y = 1 - (2 * (i + 0.5)) / 90, q = Math.sqrt(1 - y * y); b.pt(Math.cos(ph) * R + Math.cos(i * G) * q * 0.07, y * 0.07, Math.sin(ph) * R + Math.sin(i * G) * q * 0.07, -1, 1.1, 0, 0, s); }
  }
  return b.done({ mode: ORBIT, tilt: 0.42, roll: -0.3, dist: 4.5 });
}

function life(r: () => number): Shot {
  const b = new Build(r);
  const L = 3.5, turns = 2.5, R = 0.5;
  const at = (u: number, s: number): [number, number, number] => { const a = u * turns * TAU + s * 2.5; return [Math.cos(a) * R, (u - 0.5) * L, Math.sin(a) * R]; };
  for (let i = 0; i < 3300; i++) {
    const s = i % 2, u = r(), [x, y, z] = at(u, s), j = 0.062;
    const [q, w, e] = [r() + r() - 1, r() + r() - 1, r() + r() - 1];
    b.pt(x + q * j, y + w * j, z + e * j, s ? 0.9 : -0.95, 1.1);
  }
  for (let k = 0; k < 38; k++) {
    const u = (k + 0.5) / 38, A = at(u, 0), B = at(u, 1), mid = (q: number): [number, number, number] => [A[0] + (B[0] - A[0]) * q, A[1] + (B[1] - A[1]) * q, A[2] + (B[2] - A[2]) * q];
    b.ln(...A, ...mid(0.5), -0.75); b.ln(...mid(0.5), ...B, 0.75);
    for (let i = 0; i < 34; i++) { const q = i / 33, m = mid(q); b.pt(m[0] + (r() - 0.5) * 0.02, m[1] + (r() - 0.5) * 0.02, m[2] + (r() - 0.5) * 0.02, q < 0.5 ? -0.7 : 0.7, 0.95); }
  }
  return b.done({ mode: SPIN, spin: 0.95, tilt: 0.12, roll: -0.52, dist: 4.2 });
}

function mind(r: () => number): Shot {
  const b = new Build(r);
  const G = Math.PI * (3 - Math.sqrt(5));
  // Folds: a warped field whose zero lines are the grooves. Dots leave them empty; a line traces each one.
  const field = (x: number, y: number, z: number) => Math.sin(8.4 * z + 2.9 * Math.sin(3.7 * y + 1.3 * x) + 2.1 * Math.sin(4.9 * x + 2.2 * z + 1.4 * y));
  // From a point on the unit sphere to the brain: a flat inner face, a lower temporal lobe, a taper at the back.
  const shape = (nx: number, ny: number, nz: number, side: number, d: number): [number, number, number] => {
    let X = nx * 0.57 * d, Y = ny * (ny < 0 ? 0.5 : 0.68) * d;
    const Z = nz * 1.02 * d;
    if (Y < -0.16 && Z > 0.4) Y = -0.16 + (Y + 0.16) * 0.4;
    if (Z < -0.55) Y += (Z + 0.55) * 0.25;
    if (X * side < 0.05) X = 0.05 * side;
    return [X, Y + 0.14, Z];
  };
  const keep: [number, number, number][] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2700; i++) {
      const y = 1 - (2 * (i + r())) / 2700, q = Math.sqrt(1 - y * y), a = i * G + (r() - 0.5) * 0.03, nx = Math.cos(a) * q, nz = Math.sin(a) * q;
      if (nx * side < -0.2) continue;
      const f = Math.abs(field(nx * side, y, nz + side * 0.13));
      if (f < 0.34) continue;
      const p = shape(nx, y, nz, side, 0.9 + 0.12 * Math.sqrt(f));
      if (i % 11 === 0) keep.push(p);
      b.pt(...p, 0.3 + 0.35 * f, 0.85, r() * TAU);
    }
    // Trace the grooves over a grid whose pole points sideways, so the outer face is even.
    const U = 34, V = 92, node = (u: number, v: number): [number, number, number, number] => {
      const th = (u / U) * 1.62, ph = (v / V) * TAU, x = Math.cos(th) * side, y = Math.sin(th) * Math.cos(ph), z = Math.sin(th) * Math.sin(ph);
      return [x, y, z, field(x * side, y, z + side * 0.13)];
    };
    for (let u = 1; u < U; u++) for (let v = 0; v < V; v++) {
      const c = [node(u, v), node(u + 1, v), node(u + 1, v + 1), node(u, v + 1)], cross: [number, number, number][] = [];
      for (let k = 0; k < 4; k++) {
        const A = c[k]!, B = c[(k + 1) % 4]!;
        if (A[3] * B[3] >= 0) continue;
        const t = A[3] / (A[3] - B[3]);
        cross.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
      }
      if (cross.length === 2) b.ln(...shape(...cross[0]!, side, 0.99), ...shape(...cross[1]!, side, 0.99), 1);
    }
  }
  for (let i = 0; i < 700; i++) {
    const y = 1 - (2 * (i + 0.5)) / 700, q = Math.sqrt(1 - y * y), row = Math.abs(Math.sin(y * 17)) < 0.35;
    if (row) continue;
    b.pt(Math.cos(i * G) * q * 0.42, y * 0.2 - 0.44, Math.sin(i * G) * q * 0.27 - 0.6, 0.5, 0.95, r() * TAU);
  }
  for (let i = 0; i < 260; i++) { const a = r() * TAU, u = r(); b.pt(Math.cos(a) * (0.12 - 0.03 * u), -0.36 - u * 0.52, -0.3 - u * 0.12 + Math.sin(a) * 0.1, 0.45, 0.95, r() * TAU); }
  for (let i = 0; i < 46; i++) {
    const A = keep[Math.floor(r() * keep.length)]!, B = keep[Math.floor(r() * keep.length)]!;
    if (Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) > 0.75) continue;
    const at = (t: number): [number, number, number] => { const h = 1 + 0.2 * Math.sin(t * Math.PI); return [(A[0] + (B[0] - A[0]) * t) * h, (A[1] + (B[1] - A[1]) * t) * h, (A[2] + (B[2] - A[2]) * t) * h]; };
    const when = r();
    for (let k = 0; k < 14; k++) b.ln(...at(k / 14), ...at((k + 1) / 14), 2, [k / 14 + 0.001, when, 0], [(k + 1) / 14, when, 0]);
  }
  return b.done({ mode: PULSE, spin: 0.42, tilt: 0.14, yaw: 1.5, dist: 3.8 });
}

function machines(r: () => number): Shot {
  const b = new Build(r);
  const D = 0.13;
  // Meshing needs radii in proportion to teeth, and speeds in inverse proportion.
  const unit = 0.034;
  const gears: { x: number; y: number; n: number; dir: number; ph: number; hot: boolean }[] = [];
  const add = (x: number, y: number, n: number, dir: number, ph: number, hot: boolean) => gears.push({ x, y, n, dir, ph, hot });
  add(-0.42, -0.16, 20, 1, 0, false);
  const r1 = 20 * unit, r2 = 13 * unit, r3 = 9 * unit, a2 = 0.62, a3 = -0.75;
  const x2 = -0.42 + Math.cos(a2) * (r1 + r2), y2 = -0.16 + Math.sin(a2) * (r1 + r2);
  // Phase so a tooth of one meets a gap of the other along the line of centres.
  const mesh = (nA: number, phA: number, nB: number, ang: number) => { const at = ((ang - phA) * nA) / TAU; return ang + Math.PI + ((at + 0.5) / nB) * TAU; };
  add(x2, y2, 13, -1, mesh(20, 0, 13, a2), true);
  add(-0.42 + Math.cos(a3) * (r1 + r3), -0.16 + Math.sin(a3) * (r1 + r3), 9, -1, mesh(20, 0, 9, a3), false);
  for (const g of gears) {
    const R = g.n * unit, h = 0.052, speed = (g.dir * 9) / g.n, tone = g.hot ? -0.95 : 0.85, aux = [g.x, g.y, speed];
    const prof = (a: number) => { const f = (((a * g.n) / TAU) % 1 + 1) % 1, d = Math.min(f, 1 - f); return R + (d < 0.17 ? h : d > 0.29 ? -h : h - ((d - 0.17) / 0.12) * 2 * h); };
    const steps = g.n * 14;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * TAU, a1 = ((k + 1) / steps) * TAU, p = prof(a), q = prof(a1), t = a + g.ph, t1 = a1 + g.ph;
      for (const z of [D, -D]) b.ln(g.x + Math.cos(t) * p, g.y + Math.sin(t) * p, z, g.x + Math.cos(t1) * q, g.y + Math.sin(t1) * q, z, z > 0 ? (g.hot ? -1 : 0.95) : 0.25, aux);
    }
    for (let k = 0; k < g.n; k++) for (const o of [-0.17, 0.17]) { const a = ((k + o) / g.n) * TAU + g.ph, q = R + h; b.ln(g.x + Math.cos(a) * q, g.y + Math.sin(a) * q, D, g.x + Math.cos(a) * q, g.y + Math.sin(a) * q, -D, 0.35, aux); }
    for (const [ring, tn] of [[0.8, 0.5], [0.24, 0.9], [0.13, 0.9]] as const) for (let k = 0; k < 64; k++) { const a = (k / 64) * TAU, c = ((k + 1) / 64) * TAU, q = R * ring; b.ln(g.x + Math.cos(a) * q, g.y + Math.sin(a) * q, D, g.x + Math.cos(c) * q, g.y + Math.sin(c) * q, D, tn * 0.7, aux); }
    const share = Math.floor((N * g.n) / 42), spokes = g.n > 15 ? 6 : 5;
    for (let i = 0; i < share; i++) {
      const kind = r(), z = r() < 0.75 ? D : -D;
      if (kind < 0.52) { const a = r() * TAU, q = R * 0.8 + (prof(a) - R * 0.8) * r(); b.pt(g.x + Math.cos(a + g.ph) * q, g.y + Math.sin(a + g.ph) * q, z, tone * 0.8, 1, ...(aux as [number, number, number])); }
      else if (kind < 0.84) { const s = (Math.floor(r() * spokes) / spokes) * TAU, q = R * (0.24 + 0.56 * r()), off = (r() - 0.5) * R * 0.13; b.pt(g.x + Math.cos(s) * q - Math.sin(s) * off, g.y + Math.sin(s) * q + Math.cos(s) * off, z, tone * 0.7, 1, ...(aux as [number, number, number])); }
      else { const a = r() * TAU, q = R * (0.13 + 0.11 * r()); b.pt(g.x + Math.cos(a) * q, g.y + Math.sin(a) * q, z, tone, 1, ...(aux as [number, number, number])); }
    }
  }
  return b.done({ mode: GEARS, tilt: 0.2, yaw: -0.5, dist: 4 });
}

function markets(r: () => number): Shot {
  const b = new Build(r);
  const cols = 34, rows = 7, floor = -0.75;
  const tops: [number, number, number, number][] = [];
  for (let j = 0; j < rows; j++) {
    let v = 0.35 + 0.1 * r();
    for (let i = 0; i < cols; i++) {
      v = Math.max(0.1, Math.min(1.35, v + (r() - 0.44) * 0.2 + (i > 12 && i < 17 ? -0.09 : 0)));
      const front = j === rows - 1, x = -2.5 + (5 * i) / (cols - 1), z = -1.5 + j * 0.36, h = v * (front ? 1.12 : 0.92), w = 0.045;
      const ph = i * 0.42 + j * 1.1, aux = [floor, ph, front ? 0.05 : 0.14];
      for (const [dx, dz] of [[-w, -w], [w, -w], [w, w], [-w, w]] as const) b.ln(x + dx, floor, z + dz, x + dx, floor + h, z + dz, front ? 0.55 : 0.22, aux);
      const n = Math.max(5, Math.round(h * 21));
      for (let q = 0; q < n; q++) b.pt(x + (r() < 0.5 ? -w : w), floor + (h * (q + 0.5)) / n, z + (r() < 0.5 ? -w : w), front ? 0.85 : 0.42, 1, ...(aux as [number, number, number]));
      for (const [ax, az, bx, bz] of [[-w, -w, w, -w], [w, -w, w, w], [w, w, -w, w], [-w, w, -w, -w]] as const) b.ln(x + ax, floor + h, z + az, x + bx, floor + h, z + bz, front ? 0.9 : 0.4, aux);
      if (front) tops.push([x, floor + h + 0.12, z, ph]);
    }
  }
  for (let i = 1; i < tops.length; i++) {
    const A = tops[i - 1]!, B = tops[i]!;
    b.ln(A[0], A[1], A[2], B[0], B[1], B[2], -1, [floor, A[3], 0.05], [floor, B[3], 0.05]);
    for (let k = 0; k < 5; k++) b.pt(B[0], B[1], B[2], -1, 2.3, floor, B[3], 0.05);
  }
  return b.done({ mode: BARS, tilt: 0.3, yaw: -0.42, dist: 4.2, wide: 0.7 });
}

/** Letters drawn once with the device's own fonts, then turned into points. */
function glyphPoints(ch: string, want: number): [number, number][] | null {
  const S = 220, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  const draw = (t: string) => {
    g.clearRect(0, 0, S, S); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = "800 168px 'Archivo RELAY', 'Hiragino Sans', 'PingFang SC', 'Kohinoor Devanagari', 'Geeza Pro', 'Noto Sans', sans-serif";
    g.fillText(t, S / 2, S / 2 + 7);
    return g.getImageData(0, 0, S, S).data;
  };
  // A script this device has no font for draws the same empty box as a code point that does not exist.
  const box = draw('\u{10FFFE}').slice(), d = draw(ch);
  let same = true;
  const on: number[] = [];
  for (let i = 3; i < d.length; i += 4) { if (d[i] !== box[i]) same = false; if (d[i]! > 120) on.push(i >> 2); }
  if (same || on.length < 140) return null;
  // An even grid keeps the strokes crisp: a letter made of rows of dots.
  const step = Math.max(1, Math.sqrt(on.length / want)), out: [number, number][] = [];
  const hit = (v: number) => v % step < 1;
  for (const i of on) { const x = i % S, y = Math.floor(i / S); if (hit(x) && hit(y)) out.push([x / S - 0.5, 0.5 - y / S]); }
  return out.length ? out : null;
}

function language(r: () => number): Shot {
  const b = new Build(r);
  // Two layers of dots per letter, six letters round the ring.
  const sets = ['A', '文', 'अ', 'Ω', 'ع', 'あ', 'Я', 'ñ', '한'].map((ch) => glyphPoints(ch, N / 12)).filter((g): g is [number, number][] => !!g);
  const faces = Math.min(6, sets.length), R = 1.04, size = 1.24;
  for (let f = 0; f < faces; f++) {
    const g = sets[f]!, a = (f / faces) * TAU;
    for (const z of [0.05, -0.05]) for (const [u, v] of g) {
      const X = u * size, Y = v * size, Z = R + z;
      b.pt(X * Math.cos(a) + Z * Math.sin(a), Y, -X * Math.sin(a) + Z * Math.cos(a), (f % 3 === 0 ? -1 : 1) * (z > 0 ? 0.95 : 0.4), 1);
    }
  }
  for (const y of [-0.74, 0.74]) for (let k = 0; k < 96; k++) {
    const a = (k / 96) * TAU, c = ((k + 1) / 96) * TAU;
    b.ln(Math.cos(a) * 1.2, y, Math.sin(a) * 1.2, Math.cos(c) * 1.2, y, Math.sin(c) * 1.2, 0.55);
    if (k % 2 === 0) b.ln(Math.cos(a) * 1.2, y, Math.sin(a) * 1.2, Math.cos(a) * 1.27, y, Math.sin(a) * 1.27, -0.8);
  }
  return b.done({ mode: SPIN, spin: 0.62, tilt: 0.2, yaw: 0.1, dist: 4.3 });
}

/* ---------------- shader ---------------- */

const MOVE = /* glsl */ `
  uniform float uTime;
  vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
  // Where a point of a scene is now. \`glow\` returns extra brightness or an ember pulse.
  vec3 move(vec3 p, vec4 aux, int mode, vec4 pose, out float glow) {
    glow = 0.0;
    float t = uTime;
    if (mode == ${SEA}) {
      float h = 0.13 * sin(p.x * 1.7 + t * 1.5) + 0.09 * sin(p.z * 2.6 - t * 1.9 + p.x * 0.8) + 0.045 * sin(p.x * 5.1 - p.z * 3.2 + t * 2.7);
      p.y += h; glow = h * 2.6;
    } else if (mode == ${STORM}) {
      p.xz = turn(p.xz, t * 0.85 + 0.22 * sin(t * 0.7) / (0.35 + length(p.xz)));
    } else if (mode == ${GEARS}) {
      p.xy = aux.xy + turn(p.xy - aux.xy, t * 0.95 * aux.z);
    } else if (mode == ${PULSE}) {
      glow = smoothstep(0.985, 1.0, sin(t * 1.7 + aux.x)) * 3.0;
    } else if (mode == ${BARS}) {
      p.y = aux.x + (p.y - aux.x) * (1.0 + aux.z * 1.6 * sin(t * 2.1 + aux.y));
    } else if (mode == ${ORBIT}) {
      p.xz = turn(p.xz, t * aux.z);
    }
    p.xz = turn(p.xz, -pose.x);           // spin and the finger's turn
    p.yz = turn(p.yz, pose.y);            // tilt towards the viewer
    p.xy = turn(p.xy, pose.z);            // roll
    return p;
  }
`;

const pointVert = /* glsl */ `
  attribute vec4 aFrom; attribute vec4 aTo; attribute vec4 aAuxFrom; attribute vec4 aAuxTo; attribute float aRand;
  uniform int uModeFrom; uniform int uModeTo; uniform vec4 uPoseFrom; uniform vec4 uPoseTo;
  uniform float uMix; uniform float uSize; uniform float uDepth;
  varying float vTone; varying float vAlpha;
  ${MOVE}
  void main() {
    // Each point leaves at its own moment, so a cut reads as a fluid sweep, not a slide.
    float e = clamp(uMix * 1.55 - aRand * 0.55, 0.0, 1.0);
    e = e * e * (3.0 - 2.0 * e);
    float ga, gb;
    vec3 b = move(aTo.xyz, aAuxTo, uModeTo, uPoseTo, gb);
    vec3 p = b; float g = gb; float tone = aTo.w; float size = aAuxTo.w;
    if (e < 1.0) {
      vec3 a = move(aFrom.xyz, aAuxFrom, uModeFrom, uPoseFrom, ga);
      p = mix(a, b, e);
      float k = sin(e * 3.14159);
      p.xy = turn(p.xy, k * (0.35 + 0.3 * aRand));
      p *= 1.0 + k * (aRand - 0.35) * 0.42;
      g = mix(ga, gb, e); size = mix(aAuxFrom.w, aAuxTo.w, e);
      tone = e < 0.5 ? aFrom.w : aTo.w;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float near = clamp((mv.z + uDepth) * 0.5 + 0.5, 0.0, 1.0);
    vTone = (tone < 0.0 || g > 1.0) ? 1.0 : 0.0;
    vAlpha = clamp(abs(tone) + min(g, 1.0) * 0.5, 0.06, 1.0) * mix(0.1, 1.0, near);
    gl_PointSize = uSize * size * min(uDepth / -mv.z, 1.7) * mix(0.8, 1.15, near);
  }`;

const lineVert = /* glsl */ `
  attribute vec4 aPos; attribute vec4 aAux;
  uniform int uModeTo; uniform vec4 uPoseTo; uniform float uDepth;
  varying float vTone; varying float vAlpha;
  ${MOVE}
  void main() {
    float g;
    vec3 p = move(aPos.xyz, aAux, uModeTo, uPoseTo, g);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float near = clamp((mv.z + uDepth) * 0.55 + 0.5, 0.0, 1.0);
    vTone = aPos.w < 0.0 ? 1.0 : 0.0;
    vAlpha = clamp(abs(aPos.w), 0.0, 1.0) * mix(0.06, 1.0, near);
    if (aPos.w > 1.5) {
      // A signal: a short bright run travelling along the line.
      float head = fract(uTime * 0.42 + aAux.y) * 1.5;
      float d = head - aAux.x;
      vTone = 1.0;
      vAlpha = (d > 0.0 && d < 0.42 ? 1.0 - d / 0.42 : 0.0) * mix(0.0, 1.0, smoothstep(0.35, 0.6, near)) + 0.05 * near;
    }
  }`;

const frag = /* glsl */ `
  uniform vec3 uIvory; uniform vec3 uEmber; uniform float uFade;
  varying float vTone; varying float vAlpha;
  void main() { gl_FragColor = vec4(mix(uIvory, uEmber, vTone), vAlpha * uFade); }`;

/* ---------------- mount ---------------- */

export interface WorldHandle {
  /** Cut to a scene now. */
  go(i: number): void;
  /** False freezes the picture completely. */
  run(on: boolean): void;
  dispose(): void;
}
export interface WorldOptions { reducedMotion: boolean; sources: number; start: number; onTap: () => void }

export const CUT_SECONDS = 0.62;

export function mountWorld(canvas: HTMLCanvasElement, opts: WorldOptions): WorldHandle {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);
  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.1, 30);

  const makers = [world, climate, oceans, cities, space, life, mind, machines, markets, language];
  const shots: (Shot | undefined)[] = [];
  const shot = (i: number): Shot => (shots[i] ??= makers[i]!(rng(101 + i * 37), opts.sources));

  let at = opts.start, before = shot(at), now = before;
  const attr = (a: Float32Array) => new BufferAttribute(a.slice(), 4);
  const pts = new BufferGeometry();
  const aFrom = attr(now.pts), aTo = attr(now.pts), aAuxFrom = attr(now.aux), aAuxTo = attr(now.aux);
  pts.setAttribute('position', new BufferAttribute(new Float32Array(N * 3), 3));
  pts.setAttribute('aFrom', aFrom); pts.setAttribute('aTo', aTo); pts.setAttribute('aAuxFrom', aAuxFrom); pts.setAttribute('aAuxTo', aAuxTo);
  const rand = rng(9);
  pts.setAttribute('aRand', new BufferAttribute(Float32Array.from({ length: N }, () => rand()), 1));

  const shared = {
    uTime: { value: 0 }, uDepth: { value: now.dist }, uIvory: { value: new Color().setRGB(0.945, 0.937, 0.914) }, uEmber: { value: new Color().setRGB(0.894, 0.416, 0.263) },
    uModeTo: { value: now.mode }, uPoseTo: { value: [0, 0, 0, 0] },
  };
  const pMat = new ShaderMaterial({
    uniforms: { ...shared, uFade: { value: 1 }, uModeFrom: { value: now.mode }, uPoseFrom: { value: [0, 0, 0, 0] }, uMix: { value: 1 }, uSize: { value: 2 } },
    vertexShader: pointVert, fragmentShader: frag, transparent: true, depthTest: false, depthWrite: false,
  });
  const lMat = new ShaderMaterial({ uniforms: { ...shared, uFade: { value: 1 } }, vertexShader: lineVert, fragmentShader: frag, transparent: true, depthTest: false, depthWrite: false });
  const cloud = new Points(pts, pMat);
  cloud.frustumCulled = false;
  const lineGeo: (BufferGeometry | undefined)[] = [];
  const linesFor = (i: number): BufferGeometry => {
    let g = lineGeo[i];
    if (!g) {
      const l = shot(i).lines;
      g = lineGeo[i] = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(l.count * 3), 3));
      g.setAttribute('aPos', new BufferAttribute(l.pos, 4)); g.setAttribute('aAux', new BufferAttribute(l.aux, 4));
    }
    return g;
  };
  const wires = new LineSegments(linesFor(at), lMat);
  wires.frustumCulled = false;
  scene.add(wires, cloud);

  let raf = 0, last = 0, clock = 0, mix = 1, visible = true, running = true;
  let drag = 0, speed = 0, dragging = false, sx = 0, sy = 0, px = 0, moved = 0;
  let width = 0, height = 0, slow = 0;
  const poseOf = (s: Shot): [number, number, number, number] => [s.yaw + s.spin * clock + drag + (s.spin ? 0 : 0.16 * Math.sin(clock * 0.5)), s.tilt, s.roll, 0];
  const ease = (t: number) => t * t * (3 - 2 * t);

  const draw = () => {
    if (!width) return;
    const e = ease(mix), side = width > 560 || height > 360;
    // The scene stands to the right of the number on a wide stage, below it on a phone.
    const shift = (s: Shot) => (side ? 0.36 * (1 - s.wide * 0.72) : 0);
    const d = before.dist + (now.dist - before.dist) * e;
    // A short push in at each cut.
    // A narrow stage (beside the lead stories on a PC) steps back so the scene keeps clear of the number.
    const fit = side ? Math.max(1, 1.3 / (width / height)) : 1;
    camera.position.z = d * fit * (1 + 0.13 * (1 - Math.min(1, mix * 1.4)) * (mix < 1 ? 1 : 0));
    camera.fov = 32; camera.aspect = width / height;
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = -(shift(before) + (shift(now) - shift(before)) * e);
    camera.projectionMatrix.elements[9] = side ? -0.02 : 0.1;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    shared.uTime.value = clock; shared.uDepth.value = camera.position.z;
    shared.uPoseTo.value = poseOf(now); pMat.uniforms.uPoseFrom!.value = poseOf(before);
    pMat.uniforms.uMix!.value = mix; pMat.uniforms.uSize!.value = (width > 560 ? 2.5 : 2.1) * dpr;
    lMat.uniforms.uFade!.value = Math.max(0, (mix - 0.45) / 0.55) ** 2 * 0.9;
    renderer.render(scene, camera);
  };
  const resize = () => {
    width = canvas.clientWidth; height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    draw();
  };
  const tick = (t: number) => {
    raf = 0;
    if (!visible || document.hidden || !running) { last = 0; return; }
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
    // Drop to one pixel per point on a device that cannot keep up.
    if (last && t - last > 30 && dpr > 1) { if (++slow > 40) { dpr = 1; renderer.setPixelRatio(1); renderer.setSize(width, height, false); } } else slow = Math.max(0, slow - 1);
    last = t;
    clock += dt;
    if (mix < 1) mix = Math.min(1, mix + dt / CUT_SECONDS);
    if (!dragging && Math.abs(speed) > 0.0004) { drag += speed; speed *= 0.95; }
    draw();
    schedule();
  };
  const schedule = () => { if (!opts.reducedMotion && !raf && running) raf = requestAnimationFrame(tick); };

  const onDown = (e: PointerEvent) => { dragging = true; moved = 0; speed = 0; sx = px = e.clientX; sy = e.clientY; };
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    moved = Math.max(moved, Math.abs(dx), Math.abs(dy));
    if (Math.abs(dx) > Math.abs(dy)) { speed = (e.clientX - px) * 0.008; drag += speed; if (!raf) draw(); }
    px = e.clientX;
  };
  const onUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (opts.reducedMotion) speed = 0;
    if (e.type === 'pointerup' && moved < 8) opts.onTap();
  };
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  const io = new IntersectionObserver(([x]) => { visible = !!x?.isIntersecting; if (visible) schedule(); });
  io.observe(canvas);
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const onVis = () => { if (!document.hidden) schedule(); };
  document.addEventListener('visibilitychange', onVis);
  const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; };
  canvas.addEventListener('webglcontextlost', onLost);
  resize();
  schedule();

  // Build the other scenes while the page is idle, so no cut waits for geometry.
  let build = 0, built = false;
  const idle = (cb: () => void) => (window.requestIdleCallback ? window.requestIdleCallback(cb) : window.setTimeout(cb, 60)) as number;
  const next = () => {
    if (built) return;
    const i = makers.findIndex((_, k) => !shots[k]);
    if (i < 0) { built = true; return; }
    shot(i);
    build = idle(next);
  };
  build = idle(next);

  return {
    go(i) {
      if (i === at && mix >= 1) return;
      before = now; at = i; now = shot(i);
      const put = (to: BufferAttribute, data: Float32Array) => { (to.array as Float32Array).set(data); to.needsUpdate = true; };
      put(aFrom, before.pts); put(aAuxFrom, before.aux); put(aTo, now.pts); put(aAuxTo, now.aux);
      pMat.uniforms.uModeFrom!.value = before.mode; shared.uModeTo.value = now.mode;
      wires.geometry = linesFor(i);
      drag = 0; speed = 0;
      mix = opts.reducedMotion ? 1 : 0;
      if (opts.reducedMotion || !running) { mix = 1; draw(); }
      schedule();
    },
    run(on) { running = on; if (on) { last = 0; schedule(); } },
    dispose() {
      built = true;
      (window.cancelIdleCallback ?? clearTimeout)(build);
      cancelAnimationFrame(raf);
      io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('webglcontextlost', onLost);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      pts.dispose(); for (const g of lineGeo) g?.dispose();
      pMat.dispose(); lMat.dispose(); renderer.dispose();
    },
  };
}
