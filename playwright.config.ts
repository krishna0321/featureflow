import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.FEATUREFLOW_TEST_URL || 'http://127.0.0.1:4175';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 60_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    trace: 'retain-on-failure',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {},
  },
  outputDir: process.env.FEATUREFLOW_TEST_OUTPUT_DIR || 'test-results/browser',
  workers: 2,
  webServer: process.env.FEATUREFLOW_TEST_URL ? undefined : {
    command: 'npm run ' + (process.env.FEATUREFLOW_TEST_PREVIEW === '1' ? 'preview' : 'dev') + ' -w @featureflow/web -- --host 127.0.0.1 --port 4175 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
