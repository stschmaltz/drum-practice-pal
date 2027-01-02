import { defineConfig } from '@playwright/test';

// E2E_PORT: a second checkout (a worktree) can run e2e while another serves 4173.
const PORT = Number(process.env.E2E_PORT ?? 4173);

// A test about what is saved, sent or played, not where anything is drawn, is the same
// at every size: it runs on the phone alone, the tightest of the three.
const ONE_SIZE = /@one-size/;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
    // The build registers a service worker (Unit 11). Off for every spec but the
    // offline ones, which turn it on: a worker serving the app from its cache
    // would hide what a spec does to requests (page.route, a refused soundfont).
    serviceWorkers: 'block',
  },
  // The three device sizes every unit is checked at.
  projects: [
    {
      name: 'phone',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'tablet',
      grepInvert: ONE_SIZE,
      use: {
        browserName: 'chromium',
        viewport: { width: 820, height: 1180 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'desktop',
      grepInvert: ONE_SIZE,
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    // Development mode reads .env.development, so the build talks to the local Supabase stack.
    command: `npm run build -- --mode development && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
