import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

function stampServiceWorkerBuildId(): Plugin {
  return {
    name: 'sonora-stamp-sw-build-id',
    apply: 'build',
    closeBundle() {
      const swPath = path.resolve(currentDir, 'dist/sw.js');
      if (!fs.existsSync(swPath)) return;
      const raw = fs.readFileSync(swPath, 'utf8');
      const stamped = raw.replace(/__BUILD_ID__/g, String(Date.now()));
      fs.writeFileSync(swPath, stamped, 'utf8');
    },
  };
}

export default defineConfig({
  root: currentDir,
  plugins: [react(), tailwindcss(), stampServiceWorkerBuildId()],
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
