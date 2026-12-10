import { createHash } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

const checkoutPort =
  5200 +
  (createHash('sha1')
    .update(import.meta.dirname)
    .digest()
    .readUInt16BE(0) %
    800);
const PORT = Number(process.env.E2E_PORT ?? checkoutPort);

// UI e2e against the Vite dev server with the in-memory IPC mock (VITE_IPC=mock).
// Lanes add specs under tests/e2e/<lane>/.
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    // Motion off (#398): assertions never race a transition. idle.spec turns it back on.
    reducedMotion: 'reduce',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm exec vite --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    env: { VITE_IPC: 'mock' },
    reuseExistingServer: !process.env.CI && !process.env.E2E_PORT,
    timeout: 60_000,
  },
});
