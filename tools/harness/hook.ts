// The test hook every example sets on the page as `globalThis.__engineTest`. Browser checks and the session tool wait
// for `ready`, fail on `error`, and read `info`. Phase E3's debug module takes this over for engine games.

import type { Page } from '@playwright/test';

export interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
}

/** Waits until the page's hook says it is ready, then returns what it reports. Throws the page's error if it has one. */
export async function waitForHook(page: Page, timeoutMs = 30_000): Promise<TestHook> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForFunction(() => {
    const h = (globalThis as { __engineTest?: TestHook }).__engineTest;
    return h !== undefined && (h.ready || h.error !== undefined);
  }, undefined, { timeout: timeoutMs }).catch((e: unknown) => {
    throw new Error(`The page never became ready${errors.length ? `. Page errors: ${errors.join('; ')}` : ''}: ${String(e)}`);
  });
  const hook = await page.evaluate(() => (globalThis as { __engineTest?: TestHook }).__engineTest!);
  if (hook.error !== undefined) throw new Error(`The page reported an error: ${hook.error}`);
  return hook;
}
