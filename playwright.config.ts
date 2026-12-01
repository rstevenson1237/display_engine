import { defineConfig } from '@playwright/test';
import { CHROMIUM_ARGS } from './tools/harness/browser.ts';

// Browser acceptance checks: `npm run accept:<name>` runs tests/accept/<name>.spec.ts in headless Chromium.
// Each spec serves its example itself through tools/harness/serve.ts, so there is no shared web server here.
export default defineConfig({
  testDir: 'tests/accept',
  outputDir: 'test-results',
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    browserName: 'chromium',
    headless: true,
    deviceScaleFactor: 1,
    launchOptions: { args: CHROMIUM_ARGS },
  },
  expect: {
    toHaveScreenshot: {
      // Software drawing can differ by a few pixels between machines. A broken scene differs by far more.
      maxDiffPixelRatio: 0.01,
      threshold: 0.2,
      animations: 'disabled',
    },
  },
});
