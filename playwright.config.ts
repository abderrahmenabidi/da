import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  use: {
    headless: false, // professionnel = visible
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
});
