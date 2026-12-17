import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './apps/command/e2e',
  timeout: 45000,
  retries: 0,
  use: {
    baseURL: process.env.COMMAND_E2E_URL || 'https://vants-command-preview.vants.workers.dev',
    viewport: { width: 1440, height: 900 },
    headless: true,
  },
});
