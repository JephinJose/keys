import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:4173', channel: 'chrome' },
  webServer: { command: 'npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173' },
  projects: [
    { name: 'iphone-portrait', use: { viewport: { width: 390, height: 844 } } },
    { name: 'ipad-landscape', use: { viewport: { width: 1180, height: 820 } } },
    // The same screens in the other direction: only what is new, and the basics of a gig.
    { name: 'ipad-portrait', testMatch: /m[36]\.spec/, use: { viewport: { width: 820, height: 1180 } } },
    { name: 'iphone-landscape', testMatch: /m6\.spec/, use: { viewport: { width: 844, height: 390 } } },
  ],
});
