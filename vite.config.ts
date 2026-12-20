import { defineConfig } from 'vite';
import { relayServiceWorker } from './scripts/vite-sw.ts';

// RELAY client. The Worker (worker/) serves dist/ as static assets.
// The smoke harness has its own config in tests/smoke/ and never ships with this build.
export default defineConfig({
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  resolve: { alias: { react: 'preact/compat', 'react-dom': 'preact/compat' } },
  build: { outDir: 'dist', target: 'es2022', assetsInlineLimit: 0, sourcemap: false },
  plugins: [relayServiceWorker()],
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
