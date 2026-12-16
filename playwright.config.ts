import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'test',
  testMatch: '**/*.spec.ts',
  reporter: 'list',
  workers: 1,
  use: { actionTimeout: 6000 },
  projects: [
    { name: 'Android Chromium', use: { ...devices['Pixel 7'], browserName: 'chromium' } },
    { name: 'iOS WebKit', use: { ...devices['iPhone 13'], browserName: 'webkit' } },
  ],
})
