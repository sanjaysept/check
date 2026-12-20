// Technical smoke test only: proves Three.js renders, a GSAP timeline advances
// and ScrollTrigger registers and responds to native scroll. Not portfolio code.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

type Result = { ok: boolean; detail: string };
type Smoke = {
  versions: { three: string; gsap: string };
  three?: Result;
  timeline?: Result;
  scrollTrigger?: Result & { progress?: number; updates?: number };
  done: boolean;
};

const smoke: Smoke = { versions: { three: THREE.REVISION, gsap: gsap.version }, done: false };
(window as unknown as { __smoke: Smoke }).__smoke = smoke;

function testThree(): Result {
  const canvas = document.querySelector<HTMLCanvasElement>('#gl');
  if (!canvas) return { ok: false, detail: 'canvas missing' };
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  } catch (err) {
    return { ok: false, detail: `WebGL unavailable: ${String(err)}` };
  }
  renderer.setSize(320, 200, false);
  renderer.setClearColor(0x000000, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 320 / 200, 0.1, 10);
  camera.position.set(0, 0, 3);
  // A lit plane: exercises a standard material plus lighting, not just a clear.
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.9 }),
  );
  scene.add(sheet, new THREE.AmbientLight(0xffffff, 0.4));
  const key = new THREE.DirectionalLight(0xffffff, 2);
  key.position.set(0, 2, 2);
  scene.add(key);
  renderer.render(scene, camera);

  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  gl.readPixels(160, 100, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const calls = renderer.info.render.calls;
  const lit = (px[0] ?? 0) > 40 && (px[1] ?? 0) > 40 && (px[2] ?? 0) > 40;
  return {
    ok: calls >= 1 && lit,
    detail: `draw calls=${calls}, centre pixel rgba=${Array.from(px).join(',')}, webgl2=${renderer.capabilities.isWebGL2}`,
  };
}

function testTimeline(): Promise<Result> {
  const target = { x: 0 };
  const tl = gsap.timeline({ paused: true });
  tl.to(target, { x: 100, duration: 1, ease: 'none' }).to(target, { x: 200, duration: 1, ease: 'none' });
  tl.progress(0.75);
  const seekOk = Math.abs(target.x - 150) < 0.5 && tl.duration() === 2;
  const seekDetail = `seek: duration=${tl.duration()}, x at 75%=${target.x.toFixed(2)}`;
  // Then let the GSAP ticker advance it in real time.
  tl.progress(0).play();
  return new Promise((resolve) => {
    setTimeout(() => {
      const t = tl.time();
      tl.kill();
      resolve({ ok: seekOk && t > 0.1, detail: `${seekDetail}; live: time after ~400ms=${t.toFixed(3)}s` });
    }, 400);
  });
}

function setupScrollTrigger(): void {
  gsap.registerPlugin(ScrollTrigger);
  let updates = 0;
  const st = ScrollTrigger.create({
    trigger: '#trigger',
    start: 'top bottom',
    end: 'bottom top',
    onUpdate: () => { updates += 1; },
  });
  const registered = ScrollTrigger.getAll().includes(st) && typeof ScrollTrigger.refresh === 'function';
  smoke.scrollTrigger = { ok: registered, detail: `registered=${registered}, instances=${ScrollTrigger.getAll().length}` };
  // The runner scrolls the real page and then calls this to read the outcome.
  (window as unknown as { __readScroll: () => void }).__readScroll = () => {
    const progress = st.progress;
    smoke.scrollTrigger = {
      ok: registered && progress > 0 && updates > 0,
      detail: `registered=${registered}, progress after scroll=${progress.toFixed(3)}, onUpdate calls=${updates}`,
      progress,
      updates,
    };
  };
}

async function run(): Promise<void> {
  smoke.three = testThree();
  setupScrollTrigger();
  smoke.timeline = await testTimeline();
  smoke.done = true;
}

void run();
