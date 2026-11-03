import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@sonora/core': path.resolve(rootDir, 'packages/core/src/index.ts'),
      '@sonora/db': path.resolve(rootDir, 'packages/db/src/index.ts'),
      '@sonora/scanner': path.resolve(rootDir, 'packages/scanner/src/index.ts'),
      '@sonora/subsonic': path.resolve(
        rootDir,
        'packages/subsonic/src/index.ts',
      ),
      '@sonora/server': path.resolve(rootDir, 'packages/server/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/src/__tests__/**/*.test.ts'],
    environment: 'node',
  },
});
