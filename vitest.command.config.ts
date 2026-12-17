import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['workers/command-preview/**/*.vitest.test.ts', 'apps/command/**/*.vitest.test.ts'],
    environment: 'node',
  },
});
