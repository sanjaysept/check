import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Isolated technical smoke page. Builds to dist-smoke/, separate from the portfolio.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  build: {
    outDir: fileURLToPath(new URL('../../dist-smoke', import.meta.url)),
    emptyOutDir: true,
    target: 'es2022',
    // The smoke page imports all of three on purpose; size is irrelevant here.
    chunkSizeWarningLimit: 1000,
  },
});
