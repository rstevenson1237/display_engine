// The pinned artgen-generate release against the engine-facing contract (handoff Part D, docs/handoff/
// image_tools-artgen-A1-A6.md): what the engine's worker pool will rely on when E7's artgen part is built. The fixture
// is two recipes from image_tools' iso-dungeon example, one with approved variants (fixtures/recipes/README.md), and the
// kit of its billboard-crawler example (fixtures/kit-recipes/README.md).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as generate from 'artgen-generate';
import * as modelsOnly from 'artgen-generate/models';
import { articulatedModel, modelSocket, riggedModel, staticModel } from '../sprites/adapters/three.ts';
import type { AssetModule, FinishModule, LoadedRecipe, RecipeEntry, Direction } from 'artgen-generate';

const dir = new URL('./fixtures/recipes/', import.meta.url);
const bundle = JSON.parse(readFileSync(new URL('recipes.json', dir), 'utf8')) as {
  format: number; generation: number; direction: Direction; directionHash: string; recipes: Record<string, RecipeEntry>;
};
const entry = bundle.recipes.barrel!;

/** The JSON part of a `.glb`, as far as these tests read it. */
function glbJson(glb: Uint8Array): {
  nodes: { name: string; mesh?: number }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min: number[]; max: number[] }[];
} {
  const length = new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length)));
}

async function loadBarrel(): Promise<LoadedRecipe> {
  const module = await import(fileURLToPath(new URL(entry.module, dir))) as AssetModule;
  const finish = entry.finish ? await import(fileURLToPath(new URL(entry.finish, dir))) as FinishModule : undefined;
  return finish ? { entry, module, finish } : { entry, module };
}

describe('artgen-generate 0.17.0 (handoff D1 to D3)', () => {
  it('is the release at GENERATION 2, with the calls D2 lists', () => {
    expect(generate.VERSION).toBe('0.17.0');
    expect(generate.GENERATION).toBe(2);
    for (const name of ['generateModel', 'generateSprites', 'requestKey', 'generateModelArrays', 'glbToArrays', 'arraysToGlb']) {
      expect(typeof (generate as Record<string, unknown>)[name], name).toBe('function');
    }
    // The model-only entry the worker can import instead: everything but sprites.
    expect('generateSprites' in modelsOnly).toBe(false);
    expect(modelsOnly.GENERATION).toBe(generate.GENERATION);
  });

  it('works out keys from the bundle data alone, and the stored keys hold (B4.4)', () => {
    expect(bundle.format).toBe(1);
    expect(bundle.generation).toBe(generate.GENERATION);
    expect(generate.directionHash(bundle.direction)).toBe(bundle.directionHash);
    // A change here means the key algorithm or GENERATION moved: every cached model is stale.
    expect(generate.requestKey(entry, bundle.directionHash, 'model')).toBe('c74b055487ee2c70');
    expect(generate.requestKey(entry, bundle.directionHash, 'model', { variant: 0, seed: 7, params: { bulge: 0.1 } }))
      .toBe('822dc262db2bd2ae');
    expect(generate.requestKey(entry, bundle.directionHash, 'sprites')).toBe('06131e005cf68ef0');
  });

  it('generates the same bytes twice, under the key the bundle predicts, with A5 game data', async () => {
    const recipe = await loadBarrel();
    const a = generate.generateModel(recipe, bundle.direction);
    const b = generate.generateModel(recipe, bundle.direction);
    expect(a.key).toBe(generate.requestKey(entry, bundle.directionHash, 'model'));
    expect(Buffer.from(a.glb).equals(Buffer.from(b.glb))).toBe(true);
    expect(a.form).toBe('static');
    expect(a.checks.filter((c) => c.status === 'fail')).toEqual([]);
    // What the content build will read (D4) is what generation gives for variant 0.
    expect(entry.model?.game).toEqual(a.info.game);
    expect(entry.model?.lods).toEqual(a.info.lods.map((l) => l.distance));
  });

  it('round-trips the transferable arrays byte for byte (C6.5)', async () => {
    const recipe = await loadBarrel();
    const glb = generate.generateModel(recipe, bundle.direction).glb;
    const arrays = generate.generateModelArrays(recipe, bundle.direction);
    expect(Buffer.from(generate.arraysToGlb(arrays)).equals(Buffer.from(glb))).toBe(true);
    expect(generate.transferList(arrays).length).toBeGreaterThan(0);
    expect(generate.glbToArrays(glb).info).toEqual(arrays.info);
  });

  it('refuses a variant the recipe has no approval for (B6.4)', async () => {
    const recipe = await loadBarrel();
    expect(() => generate.generateModel(recipe, bundle.direction, { variant: 3 })).toThrow(/barrel: .*refused/);
  });

  it('makes the variants a released recipe is approved for, and no more', async () => {
    const urn = bundle.recipes.urn!;
    const recipe: LoadedRecipe = {
      entry: urn,
      module: await import(fileURLToPath(new URL(urn.module, dir))) as AssetModule,
      finish: await import(fileURLToPath(new URL(urn.finish!, dir))) as FinishModule,
    };
    expect(urn.vary).toMatchObject({ variants: 64 });
    const plain = generate.generateModel(recipe, bundle.direction).glb;
    const last = generate.generateModel(recipe, bundle.direction, { variant: 64 }).glb;
    expect(Buffer.from(last).equals(Buffer.from(plain))).toBe(false);
    expect(() => generate.generateModel(recipe, bundle.direction, { variant: 65 })).toThrow(/urn: .*refused/);
  });

  it('makes a released kit whose pieces fill their cell exactly, so they are drawn unscaled', async () => {
    const at = new URL('./fixtures/kit-recipes/', import.meta.url);
    const kits = JSON.parse(readFileSync(new URL('recipes.json', at), 'utf8')) as typeof bundle;
    const kit = kits.recipes['ward-kit']!;
    const recipe: LoadedRecipe = {
      entry: kit,
      module: await import(fileURLToPath(new URL(kit.module, at))) as AssetModule,
      finish: await import(fileURLToPath(new URL(kit.finish!, at))) as FinishModule,
    };
    const made = generate.generateModel(recipe, kits.direction);
    expect(made.checks.filter((c) => c.status === 'fail')).toEqual([]);
    expect(made.checks.find((c) => c.id === 'kit-edges')?.status).toBe('pass');
    const json = glbJson(made.glb);
    const extent = (piece: string, axis: 0 | 2): number[] => {
      const { mesh } = json.nodes.find((n) => n.name === `${piece}_LOD0`)!;
      const ends = json.meshes[mesh!]!.primitives.map((p) => json.accessors[p.attributes.POSITION]!);
      return [Math.min(...ends.map((a) => a.min[axis]!)), Math.max(...ends.map((a) => a.max[axis]!))];
    };
    for (const piece of ['floor', 'floor_2', 'floor_3', 'ceiling']) {
      expect(extent(piece, 0), piece).toEqual([-1, 1]);
      expect(extent(piece, 2), piece).toEqual([-1, 1]);
    }
    for (const piece of ['wall', 'wall_2', 'wall_3', 'doorway', 'arch']) expect(extent(piece, 0), piece).toEqual([-1, 1]);
  });

  it('ships the runtime 1.6.0 model loaders (D1)', () => {
    for (const f of [riggedModel, articulatedModel, staticModel, modelSocket]) expect(typeof f).toBe('function');
  });
});
