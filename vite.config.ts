import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    // VANTS AI vive en https://vants.cc/ai/ (un solo dominio). Se compila bajo /ai/ y el
    // Worker vants-ai guarda los archivos en /ai/*; el Worker vants reenvía vants.cc/ai/* aquí.
    base: '/ai/',
    build: { outDir: 'dist/ai', emptyOutDir: true },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ai/ so URLs like
      // "/ai/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist/ai');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // ai.vants.cc ya no sirve la app: su portada (y cualquier ruta sin archivo, por el
          // fallback SPA) lleva a la app en el dominio oficial, https://vants.cc/ai/.
          fs.writeFileSync(
            path.resolve(__dirname, 'dist/index.html'),
            '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>VANTS AI</title>' +
              '<meta name="robots" content="noindex"><link rel="canonical" href="https://vants.cc/ai/">' +
              '<meta http-equiv="refresh" content="0;url=https://vants.cc/ai/">' +
              '<script>location.replace("https://vants.cc/ai/")</script></head>' +
              '<body><a href="https://vants.cc/ai/">VANTS AI está en vants.cc/ai</a></body></html>\n',
          );
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'firebase/ai',
        'firebase/app-check',
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
