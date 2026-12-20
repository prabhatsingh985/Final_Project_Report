import { defineConfig } from '@playwright/test';

const server = process.env.TEST_SERVER ?? 'preview';
const baseURL = server === 'dev' ? 'http://localhost:4321' : 'http://127.0.0.1:4377';
const commands = {
  preview: 'npm run preview -- --host 127.0.0.1 --port 4377',
  dev: 'npm run dev -- --port 4321',
  cloudflare: 'npx --no-install wrangler dev --local --ip 127.0.0.1 --port 4377 --log-level error',
};

export default defineConfig({
  testDir: './tests',
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'chrome' : undefined),
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: commands[server],
    url: baseURL,
    reuseExistingServer: server === 'dev' && !process.env.CI,
  },
});
