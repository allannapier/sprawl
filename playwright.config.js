import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  use: { baseURL: 'http://localhost:8787' },
  webServer: { command: 'npm run dev', url: 'http://localhost:8787', reuseExistingServer: !process.env.CI, timeout: 90_000 },
});
