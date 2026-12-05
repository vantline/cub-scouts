import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
    testTimeout: 30000,
    // PGlite に migration を全部適用する beforeEach は、並列実行中だと 10 秒（既定）を超えることがある
    hookTimeout: 60000,
  },
});
