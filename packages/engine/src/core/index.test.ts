import { describe, expect, it } from 'vitest';
import pkg from '../../package.json' with { type: 'json' };
import { ENGINE_VERSION } from './index.ts';

describe('core entry point', () => {
  it('reports the same version as the package', () => {
    expect(ENGINE_VERSION).toBe(pkg.version);
  });
});
