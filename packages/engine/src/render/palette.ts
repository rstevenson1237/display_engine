// Colour by palette (docs/design/E16-effects-and-performance.md section 1.2). artgen draws with exact palette colours,
// so a shader can swap a key colour for the same key's colour in a row: team colours and colour variants cost no
// texture. A palette material is a copy of the source material that shares its textures and one program per key count.

import { Color, Vector3, type Material } from 'three';
import { type Content } from '../content/index.ts';
import { PaletteKind } from '../scene/index.ts';

/** Most keys and rows a palette may have. */
export const PALETTE_KEYS = 8;
export const PALETTE_ROWS = 8;

/** The row index that draws each instance with its own row (`paletteRow` attribute, as batches write). */
export const INSTANCED = 'instanced';

interface Entry {
  material: Material;
  users: number;
}

type Shader = Parameters<Material['onBeforeCompile']>[0];

const VERTEX_HEAD = /* glsl */ `
#ifdef PALETTE_INSTANCED
attribute float paletteRow;
varying float vPaletteRow;
#endif
`;
const FRAGMENT_HEAD = /* glsl */ `
uniform vec3 paletteKeys[PALETTE_KEY_COUNT];
uniform vec3 paletteColors[PALETTE_KEY_COUNT * PALETTE_ROW_COUNT];
uniform float paletteRowUniform;
#ifdef PALETTE_INSTANCED
varying float vPaletteRow;
#endif
`;
const FRAGMENT_SWAP = /* glsl */ `
{
#ifdef PALETTE_INSTANCED
  int paletteRowIndex = int(vPaletteRow + 0.5);
#else
  int paletteRowIndex = int(paletteRowUniform + 0.5);
#endif
  if (paletteRowOk(paletteRowIndex)) {
    vec3 seen = sRGBTransferOETF(vec4(diffuseColor.rgb, 1.0)).rgb;
    for (int i = 0; i < PALETTE_KEY_COUNT; i++) {
      vec3 d = abs(seen - paletteKeys[i]);
      if (max(max(d.x, d.y), d.z) < 0.006) {
        diffuseColor.rgb = paletteColors[paletteRowIndex * PALETTE_KEY_COUNT + i];
        break;
      }
    }
  }
}
`;

/**
 * Marks a material whose vertex colours are its colours (`userData[VERTEX_KEYS] = true`), as a shape-form's are. Its palette
 * swap reads them; for any other material they tint what the palette has already swapped.
 */
export const VERTEX_KEYS = 'vertexKeys';

/** Palette materials, shared by source material, palette and row. */
export class Palettes {
  readonly #content: Content;
  readonly #cache = new Map<string, Entry>();
  readonly #byMaterial = new Map<Material, string>();
  readonly #warn: (key: string, message: string) => void;

  constructor(content: Content, warn: (key: string, message: string) => void) {
    this.#content = content;
    this.#warn = warn;
  }

  /** The index of a row of a palette, or -1 (with a warning) when the palette or row does not exist. */
  row(palette: string, row: string): number {
    if (row === '') return -1;
    if (!this.#content.has(PaletteKind, palette)) {
      this.#warn(`palette:${palette}`, `recolor names no palette "${palette}": drawing its own colours`);
      return -1;
    }
    const i = this.#content.get(PaletteKind, palette).rows.findIndex((r) => r.name === row);
    if (i < 0) this.#warn(`palette:${palette}:${row}`, `palette ${palette} has no row "${row}": drawing its own colours`);
    return i;
  }

  /**
   * A copy of `source` that draws key colours in `palette`'s row `row`, or with each instance's row for `INSTANCED`.
   * Returns `source` itself when the palette does not exist. Give it back with `release`.
   */
  material<M extends Material>(source: M, palette: string, row: number | typeof INSTANCED): M {
    if (!this.#content.has(PaletteKind, palette)) {
      this.#warn(`palette:${palette}`, `recolor names no palette "${palette}": drawing its own colours`);
      return source;
    }
    const key = `${source.uuid}|${palette}|${row}|${this.#content.hash}`;
    const hit = this.#cache.get(key);
    if (hit !== undefined) {
      hit.users += 1;
      return hit.material as M;
    }
    const record = this.#content.get(PaletteKind, palette);
    const keys = record.keys.slice(0, PALETTE_KEYS);
    const rows = record.rows.slice(0, PALETTE_ROWS);
    if (record.keys.length > PALETTE_KEYS || record.rows.length > PALETTE_ROWS) {
      this.#warn(`palette:${palette}:size`, `palette ${palette} has more than ${PALETTE_KEYS} keys or rows: the rest are left out`);
    }
    const keyCount = Math.max(1, keys.length), rowCount = Math.max(1, rows.length);
    const keyValues = Array.from({ length: keyCount }, (_, i) => {
      const hex = keys[i] ?? 0;
      return new Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
    });
    const c = new Color();
    const colorValues: Vector3[] = [];
    for (let r = 0; r < rowCount; r++) {
      for (let k = 0; k < keyCount; k++) {
        const row = rows[r];
        if (row !== undefined && row.colors.length !== keys.length) {
          this.#warn(`palette:${palette}:${row.name}:length`,
            `palette ${palette} row "${row.name}" has ${row.colors.length} colours for ${keys.length} keys`);
        }
        c.setHex(row?.colors[k] ?? keys[k] ?? 0);
        colorValues.push(new Vector3(c.r, c.g, c.b));
      }
    }
    const instanced = row === INSTANCED;
    const m = source.clone() as M;
    m.defines = { ...(m.defines ?? {}), PALETTE_KEY_COUNT: keyCount, PALETTE_ROW_COUNT: rowCount };
    if (instanced) m.defines['PALETTE_INSTANCED'] = '';
    const vertexKeys = source.userData[VERTEX_KEYS] === true;
    const before = source.onBeforeCompile.bind(source);
    m.onBeforeCompile = (shader: Shader, renderer) => {
      // A source with a shader patch of its own, such as a stand-in, keeps it.
      before(shader, renderer);
      shader.uniforms['paletteKeys'] = { value: keyValues };
      shader.uniforms['paletteColors'] = { value: colorValues };
      shader.uniforms['paletteRowUniform'] = { value: instanced ? 0 : row };
      shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n#ifdef PALETTE_INSTANCED\nvPaletteRow = paletteRow;\n#endif');
      shader.fragmentShader = FRAGMENT_HEAD
        + `bool paletteRowOk(int r) { return r >= 0 && r < ${rowCount}; }\n`
        + shader.fragmentShader.replace('#include <color_fragment>', vertexKeys
          ? `#include <color_fragment>\n${FRAGMENT_SWAP}` : `${FRAGMENT_SWAP}#include <color_fragment>`);
    };
    m.customProgramCacheKey = () => `palette:${keyCount}:${rowCount}:${instanced}:${vertexKeys}:${source.customProgramCacheKey()}`;
    this.#cache.set(key, { material: m, users: 1 });
    this.#byMaterial.set(m, key);
    return m;
  }

  /** Gives back a material from `material`. The source material is never freed here. */
  release(material: Material): void {
    const key = this.#byMaterial.get(material);
    if (key === undefined) return;
    const entry = this.#cache.get(key)!;
    entry.users -= 1;
    if (entry.users > 0) return;
    this.#cache.delete(key);
    this.#byMaterial.delete(material);
    material.dispose();
  }

  /** Palette materials alive now. */
  get size(): number {
    return this.#cache.size;
  }

  dispose(): void {
    for (const { material } of this.#cache.values()) material.dispose();
    this.#cache.clear();
    this.#byMaterial.clear();
  }
}
