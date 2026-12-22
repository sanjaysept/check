// Procedural monochrome landscape, printed with a diagonal line screen.
// Seeded by the edition date so each issue has its own range. Rendered once per size
// change and once per drag step (a drag moves the sun): there is no animation loop.
import { Mesh, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3, WebGLRenderer } from 'three';

const NOISE = /* glsl */ `
  uniform float uSeed;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21) + uSeed * 17.0); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float ridged(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 6; i++) { float n = 1.0 - abs(noise(p) * 2.0 - 1.0); s += n * n * a; p = p * 2.07 + vec2(1.7, 9.2); a *= 0.48; }
    return s;
  }
  float heightAt(vec2 p) {
    // One dominant volcanic massif (position varies by issue) over ridged foothills.
    vec2 c = vec2(-1.2 + uSeed * 2.4, 6.0);
    vec2 d = (p - c) * vec2(0.36, 0.55);
    float r = length(d);
    float massif = 2.7 * exp(-pow(r, 1.9) * 1.5);
    float gullies = ridged(p * 1.6 + 3.0) * 0.22 * smoothstep(0.05, 0.9, massif / 2.7);
    float hills = ridged(p * 0.7) * 0.55 * (1.0 - smoothstep(0.4, 1.6, massif)) * smoothstep(-1.0, 4.0, p.y);
    return massif - gullies + hills;
  }
`;

// Diagonal line screen: darker tone = thicker ink lines, anti-aliased edges.
const SCREEN = /* glsl */ `
  vec3 screen(float lum) {
    float d = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / uLine) - 0.5) * 2.0;
    float aa = 2.2 / uLine;
    float cov = 1.0 - lum;
    float ink = 1.0 - smoothstep(cov - aa, cov + aa, d);
    float tone = mix(0.93, 0.05, ink);
    return vec3(tone, tone * 0.985, tone * 0.955);
  }
`;

export interface TerrainHandle { dispose(): void }

export function mountTerrain(canvas: HTMLCanvasElement, seedText: string): TerrainHandle {
  let seed = 0;
  for (let i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) % 9973;
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio || 1));
  renderer.setClearColor(0x0b0b0b, 1);

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 2, 0.1, 60);
  camera.position.set(0, 0.85, -3.4);
  camera.lookAt(0, 1.25, 6);

  const geo = new PlaneGeometry(22, 12, 300, 170);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, 4.5);
  const mat = new ShaderMaterial({
    uniforms: { uSeed: { value: (seed % 1000) / 1000 }, uLine: { value: 4.0 * Math.min(1.75, window.devicePixelRatio || 1) }, uSun: { value: new Vector3(-0.85, 0.5, 0.05) } },
    vertexShader: /* glsl */ `
      ${NOISE}
      varying vec3 vPos;
      void main() {
        vec3 p = position;
        p.y = heightAt(p.xz);
        vPos = p;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform float uLine;
      uniform vec3 uSun;
      varying vec3 vPos;
      ${SCREEN}
      void main() {
        // Per-pixel normal from the height function: detail beyond the mesh resolution.
        vec2 e = vec2(0.012, 0.0);
        vec3 n = normalize(vec3(heightAt(vPos.xz - e.xy) - heightAt(vPos.xz + e.xy), 2.0 * e.x, heightAt(vPos.xz - e.yx) - heightAt(vPos.xz + e.yx)));
        vec3 L = normalize(uSun);
        float lit = clamp(dot(n, L), 0.0, 1.0);
        float snow = smoothstep(1.55, 2.0, vPos.y) * smoothstep(0.35, 0.75, n.y);
        float depth = clamp((vPos.z + 1.0) / 10.0, 0.0, 1.0);
        float lum = 0.04 + 0.8 * pow(lit, 1.4) + snow * 0.45;
        lum = mix(lum, 0.36, depth * 0.55);      // haze toward the horizon
        gl_FragColor = vec4(screen(clamp(lum, 0.0, 1.0)), 1.0);
      }`,
  });
  scene.add(new Mesh(geo, mat));

  // Sky: plain charcoal with a faint horizontal scan texture, drawn as a backdrop quad.
  const skyScene = new Scene();
  const skyCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const skyMat = new ShaderMaterial({
    uniforms: { uLine: mat.uniforms.uLine! },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform float uLine; varying vec2 vUv; ${SCREEN} void main(){ gl_FragColor = vec4(screen(mix(0.30, 0.05, pow(vUv.y, 0.8))), 1.0); }`,
    depthWrite: false,
  });
  skyScene.add(new Mesh(new PlaneGeometry(2, 2), skyMat));

  const render = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h > 3 ? 22 : 30;
    camera.updateProjectionMatrix();
    renderer.autoClear = false;
    renderer.clear();
    renderer.render(skyScene, skyCam);
    renderer.clearDepth();
    renderer.render(scene, camera);
  };
  let timer = 0;
  const ro = new ResizeObserver(() => { clearTimeout(timer); timer = window.setTimeout(render, 120); });
  ro.observe(canvas);
  const onLost = (e: Event) => e.preventDefault();
  const onRestored = () => render();
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  // Dragging sideways carries the sun across the range, one render per frame at most.
  let raf = 0, dragging = false;
  const sun = (e: PointerEvent) => {
    if (!dragging || raf) return;
    const box = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * 2 - 1;
    raf = requestAnimationFrame(() => { raf = 0; (mat.uniforms.uSun!.value as Vector3).set(x, 0.28 + 0.5 * (1 - x * x), 0.05); render(); });
  };
  const down = (e: PointerEvent) => { dragging = true; sun(e); };
  const up = () => { dragging = false; };
  canvas.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', sun, { passive: true });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  render();
  return {
    dispose() {
      ro.disconnect();
      clearTimeout(timer); cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', sun);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      geo.dispose(); mat.dispose(); skyMat.dispose();
      renderer.dispose();
    },
  };
}
