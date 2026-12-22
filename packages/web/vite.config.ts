import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Trägt Fassung und Programmteile in den Service Worker ein und legt neben
 * jede Textdatei eine stark gepackte Kopie, die der Server direkt ausliefert.
 */
function finishBuild(): Plugin {
  const distDir = path.resolve(currentDir, 'dist');
  return {
    name: 'sonora-finish-build',
    apply: 'build',
    closeBundle() {
      const swPath = path.join(distDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const assets = fs.readdirSync(path.join(distDir, 'assets')).sort();
      const list = assets.map((name) => `'/assets/${name}',`).join('\n  ');
      const stamped = fs
        .readFileSync(swPath, 'utf8')
        .replace(/__BUILD_ID__/g, String(Date.now()))
        .replace('/* __BUILD_ASSETS__ */', list);
      fs.writeFileSync(swPath, stamped, 'utf8');

      for (const name of assets) {
        if (!/\.(?:js|css|svg)$/.test(name)) continue;
        const file = path.join(distDir, 'assets', name);
        const raw = fs.readFileSync(file);
        if (raw.byteLength < 1024) continue;
        fs.writeFileSync(`${file}.gz`, zlib.gzipSync(raw, { level: 9 }));
        fs.writeFileSync(
          `${file}.br`,
          zlib.brotliCompressSync(raw, {
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
              [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
            },
          }),
        );
      }
    },
  };
}

export default defineConfig({
  root: currentDir,
  plugins: [react(), tailwindcss(), finishBuild()],
  resolve: {
    alias: {
      '@sonora/core': path.resolve(currentDir, '../core/src/index.ts'),
    },
  },
  build: {
    outDir: path.resolve(currentDir, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('motion')) return 'vendor-motion';
          if (id.includes('@tanstack')) return 'vendor-query';
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
            return 'vendor-react';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/rest': 'http://127.0.0.1:3000',
      '/dlna': 'http://127.0.0.1:3000',
      '/healthz': 'http://127.0.0.1:3000',
    },
  },
});
