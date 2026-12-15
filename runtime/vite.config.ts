import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

// The web is built into dist/web and served by the runtime's server.
// In development, `pnpm dev:web` proxies the API to a server started with
// `node bin/drillme.js serve --port 4320`.
export default defineConfig({
  root: 'web',
  plugins: [preact()],
  build: { outDir: '../dist/web', emptyOutDir: true, assetsInlineLimit: 0 },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:4320',
      '/cockpit': { target: 'http://127.0.0.1:4320', ws: true },
    },
  },
});
