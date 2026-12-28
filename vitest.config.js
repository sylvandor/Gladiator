import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'tests/**/*.test.js',
      'src/engine/__tests__/**/*.test.js',
      'src/server/__tests__/**/*.test.js',
    ],
  },
});
