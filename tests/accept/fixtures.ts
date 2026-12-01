// Shared Playwright fixtures for browser checks. `example` serves the example named by the test file's
// `test.use({ exampleName })` once per worker and closes it at the end.

import { test as base, expect } from '@playwright/test';
import { serveExample, type ServedExample } from '../../tools/harness/serve.ts';

export { waitForHook } from '../../tools/harness/hook.ts';

export const test = base.extend<{}, { exampleName: string; example: ServedExample }>({
  exampleName: ['smoke', { option: true, scope: 'worker' }],
  example: [async ({ exampleName }, use) => {
    const served = await serveExample(exampleName);
    await use(served);
    await served.close();
  }, { scope: 'worker' }],
});

export { expect };
