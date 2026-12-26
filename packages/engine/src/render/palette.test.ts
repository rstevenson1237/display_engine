// Palette materials in Node (docs/design/E16-effects-and-performance.md section 1.2): shared by source, palette and row,
// sharing the source's textures, freed with their last user, and patched into the shader where the map was read.

import { describe, expect, it } from 'vitest';
import { MeshLambertMaterial, Texture } from 'three';
import { compileOrThrow } from '../content/fixtures.ts';
import { scenePlugin } from '../scene/index.ts';
import { INSTANCED, Palettes, VERTEX_KEYS } from './palette.ts';

const content = compileOrThrow({
  'game.kdl': 'game title="Colours"',
  'look.kdl': `
palette "teams" {
    key "#b8bcc8" "#d8c890"
    row "blue" "#4a8cff" "#5a9cff"
    row "red" "#ff5a4a" "#ff7a6a"
}
`,
}, [scenePlugin]);

describe('palettes', () => {
  it('share one copy per source, palette and row, keep the source textures, and free it with the last user', () => {
    const warnings: string[] = [];
    const palettes = new Palettes(content, (_k, m) => warnings.push(m));
    const map = new Texture();
    const source = new MeshLambertMaterial({ map });
    const red = palettes.row('teams', 'red');
    expect(red).toBe(1);
    const a = palettes.material(source, 'teams', red);
    const b = palettes.material(source, 'teams', red);
    const blue = palettes.material(source, 'teams', palettes.row('teams', 'blue'));
    const each = palettes.material(source, 'teams', INSTANCED);
    expect(b).toBe(a);
    expect(blue).not.toBe(a);
    expect(a.map).toBe(map);
    expect(palettes.size).toBe(3);
    palettes.release(a);
    expect(palettes.size).toBe(3);
    palettes.release(b);
    palettes.release(blue);
    palettes.release(each);
    expect(palettes.size).toBe(0);
    expect(warnings).toEqual([]);
    // An unknown row or palette draws the source and warns.
    expect(palettes.row('teams', 'green')).toBe(-1);
    expect(palettes.material(source, 'nope', 0)).toBe(source);
    expect(warnings).toHaveLength(2);
  });

  it('swap key colours after the map is read, from a uniform row or each instance\'s', () => {
    const palettes = new Palettes(content, () => {});
    const source = new MeshLambertMaterial();
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: 'void main() {\n#include <begin_vertex>\n}',
      fragmentShader: 'void main() {\n#include <map_fragment>\n#include <color_fragment>\n}',
    };
    const m = palettes.material(source, 'teams', INSTANCED);
    m.onBeforeCompile(shader as never, undefined as never);
    expect(m.defines).toMatchObject({ PALETTE_KEY_COUNT: 2, PALETTE_ROW_COUNT: 2, PALETTE_INSTANCED: '' });
    expect(shader.vertexShader).toContain('vPaletteRow = paletteRow;');
    expect(shader.fragmentShader.indexOf('#include <map_fragment>')).toBeLessThan(shader.fragmentShader.indexOf('paletteKeys[i]'));
    expect((shader.uniforms['paletteColors']!.value as unknown[]).length).toBe(4);
    expect(m.customProgramCacheKey()).toContain('palette:2:2:true');
  });

  it('swap after the vertex colours for a material whose colours they are', () => {
    const palettes = new Palettes(content, () => {});
    const patched = (source: MeshLambertMaterial): string => {
      const shader = {
        uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <map_fragment>\n#include <color_fragment>',
      };
      palettes.material(source, 'teams', 0).onBeforeCompile(shader as never, undefined as never);
      return shader.fragmentShader;
    };
    const at = (s: string): boolean => s.indexOf('#include <color_fragment>') < s.indexOf('vec3 seen');
    const parts = new MeshLambertMaterial({ vertexColors: true });
    parts.userData[VERTEX_KEYS] = true;
    expect(at(patched(parts))).toBe(true);
    expect(at(patched(new MeshLambertMaterial({ vertexColors: true })))).toBe(false);
  });
});
