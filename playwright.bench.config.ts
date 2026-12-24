import { defineConfig, devices } from '@playwright/test';

/** Benchmarks: one at a time, on an optimized build. Run with `npm run bench`. */
const port = process.env.PLAYWRIGHT_PORT ?? '4174';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/bench',
  // Parallel tests would measure each other.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  forbidOnly: true,
  reporter: [['list'], ['./tests/bench/reporter.ts']],
  use: {
    baseURL,
    locale: 'en-US',
    trace: 'off',
    serviceWorkers: 'block',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run preview -- --outDir node_modules/.cache/bench --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    // A server left over from another build would be measured instead of this one.
    reuseExistingServer: false,
  },
});
