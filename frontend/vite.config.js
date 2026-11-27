import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The build is written into ../static, which FastAPI already serves:
//   GET /            -> static/index.html
//   GET /static/...  -> static/assets/*
// so the Python backend and the Render deploy need no changes and no Node.
export default defineConfig({
  plugins: [react()],
  base: '/static/',
  build: {
    outDir: '../static',
    emptyOutDir: true,
    target: 'es2022',
    // never inline assets as data: URLs, the backend CSP (font-src → 'self') would block them
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8000' },
  },
});
