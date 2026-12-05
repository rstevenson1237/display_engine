import { describe, expect, it } from 'vitest';
import { ENGINE_CONTENT, readLayers } from './node.ts';
import { compileContent } from '../compile.ts';
import { scenePlugin } from '../../scene/index.ts';

describe('the engine content layer', () => {
  it('is found by ENGINE_CONTENT and compiles with the scene plugin', () => {
    const layers = readLayers(ENGINE_CONTENT, ['.']);
    expect(layers[0]!.files.map((f) => f.path)).toContain('render.kdl');
    const result = compileContent(layers, [scenePlugin]);
    expect(result.errors).toEqual([]);
    expect(Object.keys(result.content!.kinds['quality']!).sort()).toEqual(['high', 'low', 'medium']);
  });
});
