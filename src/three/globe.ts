// Interactive red wireframe globe. Each point is a research source; tapping
// the globe opens the source explorer. Renders on demand: idle rotation only
// while visible, at ~30 fps, never under reduced motion.
import {
  BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, PerspectiveCamera,
  Points, PointsMaterial, Scene, WebGLRenderer,
} from 'three';

export interface GlobeHandle { dispose(): void; setNodes(ids: string[], failing: Set<string>): void }

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}

function latLongLines(r: number, lat = 9, lon = 16, seg = 72): Float32Array {
  const pts: number[] = [];
  for (let i = 1; i < lat; i++) {
    const phi = (i / lat) * Math.PI;
    const y = r * Math.cos(phi), rr = r * Math.sin(phi);
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2, b = ((j + 1) / seg) * Math.PI * 2;
      pts.push(rr * Math.cos(a), y, rr * Math.sin(a), rr * Math.cos(b), y, rr * Math.sin(b));
    }
  }
  for (let i = 0; i < lon; i++) {
    const a = (i / lon) * Math.PI * 2;
    for (let j = 0; j < seg / 2; j++) {
      const p = (j / (seg / 2)) * Math.PI, q = ((j + 1) / (seg / 2)) * Math.PI;
      pts.push(r * Math.sin(p) * Math.cos(a), r * Math.cos(p), r * Math.sin(p) * Math.sin(a),
        r * Math.sin(q) * Math.cos(a), r * Math.cos(q), r * Math.sin(q) * Math.sin(a));
    }
  }
  return new Float32Array(pts);
}

export function mountGlobe(canvas: HTMLCanvasElement, opts: { reducedMotion: boolean; onTap: () => void }): GlobeHandle {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.1, 20);
  camera.position.set(0, 0.35, 4.2);
  camera.lookAt(0, 0, 0);

  const globe = new Group();
  globe.rotation.z = 0.18;
  scene.add(globe);
  const lineGeo = new BufferGeometry();
  lineGeo.setAttribute('position', new Float32BufferAttribute(latLongLines(1), 3));
  const lineMat = new LineBasicMaterial({ color: 0xe46a43, transparent: true, opacity: 0.9 });
  globe.add(new LineSegments(lineGeo, lineMat));

  // Outer orbit rings — the "instrument" layer.
  const ringGeo = new BufferGeometry();
  const ring: number[] = [];
  for (const [r, tilt] of [[1.28, 0.5], [1.42, -0.32]] as const) {
    for (let j = 0; j < 96; j++) {
      const a = (j / 96) * Math.PI * 2, b = ((j + 1) / 96) * Math.PI * 2;
      if (j % 4 === 3) continue; // dashed
      const p = (t: number) => [r * Math.cos(t), r * Math.sin(t) * Math.sin(tilt), r * Math.sin(t) * Math.cos(tilt)];
      ring.push(...p(a), ...p(b));
    }
  }
  ringGeo.setAttribute('position', new Float32BufferAttribute(ring, 3));
  const ringMat = new LineBasicMaterial({ color: 0xf1efe9, transparent: true, opacity: 0.35 });
  scene.add(new LineSegments(ringGeo, ringMat));

  const nodeGeo = new BufferGeometry();
  const nodeMat = new PointsMaterial({ size: 3.5 * Math.min(2, window.devicePixelRatio || 1), sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.8 });
  const nodes = new Points(nodeGeo, nodeMat);
  globe.add(nodes);

  let raf = 0, last = 0, visible = true, dragging = false, startX = 0, startY = 0, startRot = 0, moved = 0;

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  };
  const draw = () => renderer.render(scene, camera);
  const tick = (t: number) => {
    raf = 0;
    if (!visible || document.hidden) return;
    if (t - last > 33) { globe.rotation.y += 0.0035; draw(); last = t; }
    schedule();
  };
  const schedule = () => { if (!opts.reducedMotion && !raf && !dragging) raf = requestAnimationFrame(tick); };

  const onDown = (e: PointerEvent) => { dragging = true; moved = 0; startX = e.clientX; startY = e.clientY; startRot = globe.rotation.y; };
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    moved = Math.max(moved, Math.abs(dx), Math.abs(dy));
    if (Math.abs(dx) > Math.abs(dy)) { globe.rotation.y = startRot + dx * 0.01; draw(); }
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    if (moved < 8) opts.onTap();
    schedule();
  };
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible) schedule(); });
  io.observe(canvas);
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const onVis = () => { if (!document.hidden) schedule(); };
  document.addEventListener('visibilitychange', onVis);
  const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; };
  canvas.addEventListener('webglcontextlost', onLost);
  resize();
  schedule();

  return {
    setNodes(ids, failing) {
      const pos: number[] = [], col: number[] = [];
      for (const id of ids) {
        const u = hash(id), v = hash(id + '#');
        const theta = u * Math.PI * 2, phi = Math.acos(2 * v - 1);
        pos.push(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
        const bad = failing.has(id);
        col.push(bad ? 0.94 : 0.95, bad ? 0.22 : 0.94, bad ? 0.06 : 0.91);
      }
      nodeGeo.setAttribute('position', new Float32BufferAttribute(pos, 3));
      nodeGeo.setAttribute('color', new Float32BufferAttribute(col, 3));
      draw();
    },
    dispose() {
      cancelAnimationFrame(raf);
      io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('webglcontextlost', onLost);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      lineGeo.dispose(); ringGeo.dispose(); nodeGeo.dispose(); lineMat.dispose(); ringMat.dispose(); nodeMat.dispose();
      renderer.dispose();
    },
  };
}
