import { describe, expect, it } from 'vitest';
import { firstParagraph, pageName, withoutPaths } from './build.ts';

describe('the reference pages', () => {
  it('name pages from entry points', () => {
    expect(pageName('./core')).toBe('core.md');
    expect(pageName('./kit-common/sim')).toBe('kit-common-sim.md');
  });

  it('keep a doc comment\'s first paragraph on one line', () => {
    expect(firstParagraph('Loads it.\nSafely.\n\nMore detail.')).toBe('Loads it. Safely.');
  });

  it('name types by package, never by this machine\'s path', () => {
    expect(withoutPaths('Promise<typeof import("/home/x/repo/node_modules/@dimforge/rapier/dist/exports")>'))
      .toBe('Promise<typeof import("@dimforge/rapier/dist/exports")>');
  });
});
