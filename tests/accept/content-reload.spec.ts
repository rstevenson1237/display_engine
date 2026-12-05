// E2 acceptance (data contract 7.2 test 13): in development, saving a KDL file changes a live entity's config field
// without a page reload. The check edits the warden prefab of examples/content-demo and puts it back afterwards.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';
import { repoRoot, serveExampleDev, type ServedExample } from '../../tools/harness/serve.ts';
import { waitForHook, type TestHook } from '../../tools/harness/hook.ts';

const test = base.extend<{}, { dev: ServedExample }>({
  dev: [async ({}, use) => {
    const served = await serveExampleDev('content-demo');
    await use(served);
    await served.close();
  }, { scope: 'worker' }],
});

const prefabFile = path.join(repoRoot, 'examples/content-demo/content/prefabs/warden.kdl');

async function info(page: import('@playwright/test').Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => (globalThis as { __engineTest?: TestHook }).__engineTest!.info);
}

test('saving a KDL file changes the live warden without a page reload', async ({ page, dev }) => {
  const original = readFileSync(prefabFile, 'utf8');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(dev.url);
    const first = (await waitForHook(page)).info;
    expect(first.max).toBe(60);
    expect(first.rate).toBe(2);
    expect(first.name).toBe('The warden');
    expect(first.announcement).toBe('The yard is quiet.');

    // Let health regenerate a little, so the check can see that state survives the reload.
    await page.waitForFunction(() => {
      const i = (globalThis as { __engineTest?: TestHook }).__engineTest!.info;
      return (i.hp as number) > 11;
    });

    writeFileSync(prefabFile, original.replace('max=60', 'max=75').replace('rate=2', 'rate=0'));
    await page.waitForFunction(() => (globalThis as { __engineTest?: TestHook }).__engineTest!.info.max === 75, undefined, { timeout: 20_000 });

    const after = await info(page);
    expect(after.pageLoad, 'the page was not reloaded').toBe(first.pageLoad);
    expect(after.reloads).toBe(1);
    expect(after.rate).toBe(0);
    expect(after.hp as number, 'state fields keep their live value').toBeGreaterThan(11);
    expect(after.tick as number).toBeGreaterThan(first.tick as number);
    expect(errors).toEqual([]);
  } finally {
    writeFileSync(prefabFile, original);
  }
  // Wait for the plugin to compile the restored file, so the generated files match the committed ones.
  await page.waitForFunction(() => (globalThis as { __engineTest?: TestHook }).__engineTest!.info.max === 60, undefined, { timeout: 20_000 });
});
