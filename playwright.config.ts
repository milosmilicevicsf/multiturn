import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: [['list'], ['html', { open: 'never' }]],
  retries: process.env.CI ? 1 : 0,
  projects: [
    { name: 'unit', testDir: './tests' },
    { name: 'examples', testDir: './examples' },
  ],
});
