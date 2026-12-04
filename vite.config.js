import { defineConfig } from 'vite';

// @ffmpeg/ffmpeg запускает собственный Worker — Vite не должен его пре-бандлить,
// иначе в dev-режиме воркер не находится.
export default defineConfig({
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
  worker: { format: 'es' },
  build: { target: 'es2020', chunkSizeWarningLimit: 1000 },
});
