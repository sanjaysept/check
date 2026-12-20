import { defineConfig } from 'vite';

// Portfolio app (Phase 2 lives in src/). The smoke harness has its own
// config in tests/smoke/ and never ships with this build.
export default defineConfig({
  build: { outDir: 'dist', target: 'es2022' },
});
