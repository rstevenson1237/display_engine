// Shared Playwright fixtures for browser checks. `example` serves the example named by the test file's
// `test.use({ exampleName })` once per worker and closes it at the end.

import { cpSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { repoRoot, serveExample, type ServedExample } from '../../tools/harness/serve.ts';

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

/** Steps a manual-mode page `ticks` ticks through its hook's `step`, draws a frame, and returns the hook's `info`. */
export function stepHook<T>(page: Page, ticks: number, alpha = 0): Promise<T> {
  return page.evaluate(([t, a]) => {
    const hook = (globalThis as unknown as { __engineTest: { step(t: number, a: number): void; info: unknown } }).__engineTest;
    hook.step(t!, a!);
    return hook.info;
  }, [ticks, alpha]) as Promise<T>;
}

/**
 * Mouse movement as the browser reports it under pointer lock: `movementX` and `movementY` with no cursor, so a turn
 * is never cut short at the edge of the window. Playwright's own mouse moves a cursor; the first move on a page
 * reports the whole way from the corner, and under pointer lock Chromium pairs each move with one back. The event
 * reaches the same listener as a real one (E6 findings).
 */
export function mouseLook(page: Page, dx: number, dy: number): Promise<void> {
  return page.evaluate(([x, y]) => {
    globalThis.dispatchEvent(new MouseEvent('mousemove', { movementX: x!, movementY: y! }));
  }, [dx, dy]);
}

/**
 * Copies an example into `.session/<to>`, so that a check can edit its files. The copy lies in the repository to find the same
 * packages. `without` names files to leave out. Remove the folder when done.
 */
export function copyExample(example: string, to: string, without: readonly string[] = []): string {
  const dir = path.join(repoRoot, '.session', to);
  rmSync(dir, { recursive: true, force: true });
  cpSync(path.join(repoRoot, 'examples', example), dir, {
    recursive: true, filter: (from) => !/[\\/](node_modules|dist)$/.test(from) && !without.includes(path.basename(from)),
  });
  writeFileSync(path.join(dir, 'tsconfig.json'), '{}');
  return dir;
}
