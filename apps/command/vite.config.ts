import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const configDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.resolve(configDir),
  base: '/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: path.resolve(configDir, '../../workers/command-preview/public'),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5179,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/healthz': 'http://127.0.0.1:8787',
      '/readyz': 'http://127.0.0.1:8787',
    },
  },
});
