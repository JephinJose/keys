import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:4173', channel: 'chrome' },
  webServer: { command: 'npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173' },
  projects: [
    { name: 'iphone-landscape', use: { viewport: { width: 844, height: 390 } } },
    { name: 'ipad-landscape', use: { viewport: { width: 1180, height: 820 } } },
    // Upright is not how Keys is used, but a turned device must not leave you stuck.
    { name: 'iphone-portrait', testMatch: /m[36]\.spec/, use: { viewport: { width: 390, height: 844 } } },
  ],
});
