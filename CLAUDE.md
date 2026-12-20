# Portfolio: project instructions

A cinematic, touch-first 3D portfolio: a floating sheet of paper, soft overhead
lighting and scroll-driven transitions. Built with Vite, TypeScript, Three.js and
GSAP + ScrollTrigger.

## Status

- **Phase 1 (done): tooling, skills and smoke test only.** No creative work yet.
- **Phase 2 (next): creative build.** Wait for the owner's creative direction
  before designing or building the portfolio scene. Do not start it unprompted.

## Constraints

- The owner works from an iPad in Claude Code cloud sessions. Assume no local PC.
- Free tools and the existing plan only: no paid APIs, extra credits, hosting
  changes or deployments. Do not publish or deploy the site.
- Work on a `claude/...` branch. Never commit to or merge into the default branch
  without explicit permission.
- Never commit `node_modules/`, `dist/`, `dist-smoke/`, `.env*` or credentials.
- npm is the package manager. Keep `package-lock.json` committed.

## Commands

```bash
npm ci                    # install exact locked deps (run first in a fresh session)
npm run dev               # Vite dev server (portfolio, src/)
npm run typecheck         # tsc --noEmit
npm run build             # typecheck + production build -> dist/
npm run smoke             # build tests/smoke -> dist-smoke/, run in headless Chromium
npm run verify:skills     # check .claude/skills metadata, refs, licenses, provenance, git tracking
npm run check             # all of the above
```

`npm run smoke` uses the Playwright + Chromium pre-installed in the cloud container
(`require('playwright')`). Do not `npm install playwright` or run `playwright install`.
It exits 2 with "SKIPPED" if Playwright is absent. It checks:

1. Three.js renders a frame (a lit plane; reads back the centre pixel).
2. A GSAP timeline seeks correctly and advances in real time on the ticker.
3. ScrollTrigger registers and updates its progress from a real native `window.scrollTo`.

A screenshot goes to `tests/smoke/artifacts/smoke.png` (git-ignored).

## Layout

```
index.html, src/          portfolio app (Phase 1 placeholder; Phase 2 goes here)
vite.config.ts            portfolio build -> dist/
tests/smoke/              isolated stack smoke test, own Vite config -> dist-smoke/
scripts/verify-skills.mjs skill verifier (uses scripts/skill-tree-hash.mjs)
.claude/skills/           13 project-local skills + skills-lock.json (provenance)
```

Keep the smoke test separate from the portfolio. Never import from `tests/` in `src/`.

## Skill map

Project-local skills live in `.claude/skills/<name>/`. Each is a verbatim copy of
upstream at the commit in `.claude/skills/skills-lock.json` (with `treeSha256`), plus
the upstream repo's root license where the skill folder had none.

| Skill | Use it for | Source (repo @ commit) | License |
|---|---|---|---|
| frontend-design | Overall aesthetic direction, typography, avoiding template looks | anthropics/skills @ c82f95b | Apache-2.0 |
| impeccable | Design critique, audit, polish, animate, adapt (`/impeccable ...`) | pbakaus/impeccable @ ba1ff6f | Apache-2.0 |
| build-threejs-scroll-worlds | One persistent 3D world driven by native scroll; camera journeys, chapters | MengTo/Skills @ b94a46d | MIT |
| 3d-paper-material | The paper sheet itself: fibres, deckle edge, thickness, back-lit translucency | MengTo/Skills @ b94a46d | MIT |
| paper-cinder-transition | Paper-burn transition between chapters/scenes (WebGL composite pass) | MengTo/Skills @ b94a46d | MIT |
| gsap-core | Tweens, easing, `gsap.matchMedia()` incl. reduced motion | greensock/gsap-skills @ aed9cfd | MIT |
| gsap-timeline | Sequencing and choreography | greensock/gsap-skills @ aed9cfd | MIT |
| gsap-scrolltrigger | Scroll-linked scrub, pinning, triggers | greensock/gsap-skills @ aed9cfd | MIT |
| gsap-performance | Transforms over layout, batching, jank fixes | greensock/gsap-skills @ aed9cfd | MIT |
| threejs-shaders | Custom GLSL / TSL, extending built-in materials | CloudAI-X/threejs-skills @ 0e18186 | MIT |
| threejs-materials | Material choice and tuning (PBR, physical, transmission) | CloudAI-X/threejs-skills @ 0e18186 | MIT |
| threejs-performance | Draw calls, fill rate, memory, mobile GPU budgets | CloudAI-X/threejs-skills @ 0e18186 | MIT |
| threejs-interaction | Raycasting, touch/pointer input, controls | CloudAI-X/threejs-skills @ 0e18186 | MIT |

Skill notes:

- **impeccable**: the upstream `.claude/settings.json` hooks (SessionStart,
  PostToolUse, Stop) were deliberately **not** installed. Its `scripts/impeccable`
  launcher downloads a checksum-verified engine binary from the project's GitHub
  releases the first time a verb such as `context` runs. That is free, but it is a
  download: the binary lands in the git-ignored `scripts/bin/` or `~/.impeccable/`.
  If the launcher is blocked, the skill says to read PRODUCT.md / DESIGN.md directly.
- The MengTo skills ship demos (`demo.html`, `demo/`) and `agents/openai.yaml`
  (Codex metadata, harmless). Read the demos as reference only; do not copy their
  art or worlds into the portfolio.
- To update a skill: re-copy the upstream folder, update its entry in
  `skills-lock.json` (commit + `treeSha256`), run `npm run verify:skills`. The verifier
  flags local edits as "modified since install". Preserve deliberate customizations.

## Phase 2 requirements (non-negotiable)

- **Native touch scrolling.** The page scrolls with the browser's own scroll
  (momentum, rubber-banding). No scroll-jacking, no `preventDefault` on touch/wheel,
  no smooth-scroll libraries that replace native scroll. Drive WebGL from scroll
  position via ScrollTrigger (`scrub`). Use `ScrollTrigger.config({ ignoreMobileResize: true })`
  and design for the iOS URL-bar resize (`svh`/`dvh`, avoid `100vh` traps).
- **Touch-first input.** Pointer events, adequate hit targets (≥44 px), no hover-only
  affordances, `touch-action` set deliberately on the canvas.
- **Portrait and landscape.** Layouts and camera framing for both iPad orientations
  and phones; re-frame on `resize`/orientation change; respect safe-area insets
  (`viewport-fit=cover` + `env(safe-area-inset-*)`).
- **Reduced motion.** Honour `prefers-reduced-motion` via `gsap.matchMedia()`:
  replace scrubbed camera moves and burn transitions with cuts or gentle fades;
  content stays fully reachable.
- **WebGL fallback.** Detect WebGL failure or context loss
  (`webglcontextlost`) and show a static, styled, fully readable fallback (image of the
  sheet + content). Content must never depend on WebGL.
- **Performance on iPad GPUs.** Cap device pixel ratio (~1.5–2), keep draw calls and
  shadow maps lean, pause rendering when hidden or offscreen, tree-shake three imports.
- **Testing honesty.** Cloud tests run headless Chromium only. Do not claim
  physical iPad or Safari testing; list it as untested unless the owner reports it.
