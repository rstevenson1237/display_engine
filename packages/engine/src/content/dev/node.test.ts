import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUDIO_CONTENT, compileGame, ENGINE_CONTENT, KIT_COMMON_CONTENT, KIT_FPS_CONTENT, KIT_RTS_CONTENT, KIT_TPS_CONTENT, readLayers,
} from './node.ts';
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

describe('content layers', () => {
  it('exist for every path the engine exports', () => {
    for (const dir of [ENGINE_CONTENT, AUDIO_CONTENT, KIT_COMMON_CONTENT, KIT_FPS_CONTENT, KIT_TPS_CONTENT, KIT_RTS_CONTENT]) {
      expect(existsSync(dir), dir).toBe(true);
    }
  });

  it('warn when a listed folder is missing, and still compile the rest (issue 40)', () => {
    const game = path.join(ENGINE_CONTENT, '..');
    const config = { title: 'x', layers: [ENGINE_CONTENT, 'no-such-layer'], plugins: [scenePlugin] };
    const result = compileGame(game, config);
    expect(result.content).toBeDefined();
    expect(result.warnings.map((w) => `${w.file} ${w.message}`)).toEqual([
      'content.config.ts the layer "no-such-layer" is not a folder, so nothing is read from it']);
    expect(compileGame(game, { ...config, layers: [ENGINE_CONTENT] }).warnings).toEqual([]);
  });
});
