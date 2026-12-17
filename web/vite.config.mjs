import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// WEBSITE 17.12.2026 (ADR-048): lokal `npm run dev` (Port 5173) – /api und /auth gehen an das Backend (dist/web.js, Port 8090).
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:8090', '/auth': 'http://127.0.0.1:8090' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
