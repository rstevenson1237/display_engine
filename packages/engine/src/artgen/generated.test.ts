// Models generated at load time (E7 design note 9): asset keys, variants from seeds, and the worker's recipe job run
// against the pinned artgen-generate with the iso-dungeon barrel (fixtures/recipes/README.md).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateModel, requestKey, type AssetModule, type FinishModule, type RecipeEntry, type Direction } from 'artgen-generate/models';
import { createSim, loadData, Origin, Parent, Transform } from '../core/index.ts';
import { compileContent, loadContent } from '../content/index.ts';
import { ArtModel, scenePlugin } from '../scene/index.ts';
import { serveGenerators } from '../procgen/serve.ts';
import { type GenJob, type GenReply, type RecipeJob } from '../procgen/pool.ts';
import { generatedModelKey, modelRequestOf, parseGeneratedId, prefabModelRequest, seedOf, variantOf } from './generated.ts';

const dir = new URL('./fixtures/recipes/', import.meta.url);
const bundle = JSON.parse(readFileSync(new URL('recipes.json', dir), 'utf8')) as {
  direction: Direction & { version: number }; directionHash: string; recipes: Record<string, RecipeEntry>;
};
const plain = bundle.recipes['barrel']!;
/** The barrel approved for 64 variants with `bulge` open, as image_tools' own sweep test approves it. */
const varied: RecipeEntry = {
  ...plain,
  vary: { variants: 64, open: { bulge: { min: 0.05, max: 0.2 } }, sourceHash: plain.sourceHash, direction: bundle.direction.version, swept: 76 },
};

describe('generated model keys and variants', () => {
  it('names a request in its asset key and reads it back', () => {
    const r = { model: 'barrel', variant: 7, params: { hoops: 3, bulge: 0.1 } };
    const key = generatedModelKey(r);
    expect(key).toBe('model-gen:barrel/7?bulge=0.1&hoops=3');
    expect(parseGeneratedId(key.slice('model-gen:'.length))).toEqual(r);
    expect(generatedModelKey({ model: 'barrel', variant: 0, params: {} })).toBe('model-gen:barrel/0');
  });

  it('picks 1 + (seed mod variants) for a varied model, and 0 otherwise', () => {
    expect(variantOf(true, 64, 0)).toBe(1);
    expect(variantOf(true, 64, 130)).toBe(3);
    expect(variantOf(true, 64, -1)).toBe(1 + (0xffffffff % 64));
    expect(variantOf(false, 64, 130)).toBe(0);
    expect(variantOf(true, 0, 130)).toBe(0);
  });

  const content = loadContent(compileContent([{ name: 'game', files: [{ path: 'a.kdl', text: `
model "barrel" file="" variants=64
model "crate" file=""
prefab "varied" {
    art-model "barrel" bake="load" vary=#true
    child "lid" {
        art-model "barrel" bake="load" vary=#true
    }
}
prefab "plain" {
    art-model "barrel" bake="load" {
        param "bulge" 0.1
    }
}
prefab "unapproved" {
    art-model "crate" bake="load" vary=#true
}
prefab "file" {
    art-model "barrel"
}
` }] }], [scenePlugin]).content!);

  it("takes an entity's variant from its seed, and a child's from its root", () => {
    const sim = createSim({ content, plugins: [scenePlugin], seed: 5 });
    const w = sim.world;
    const e = w.instantiate('varied', Transform.with({}));
    const seed = w.get(e, Origin)!.seed;
    const lid = w.query(Parent).entities().find((c) => w.get(c, Parent)!.entity === e)!;
    expect(seedOf(w, lid)).toBe(seed);
    const r = modelRequestOf(w, e, content)!;
    expect(r).toEqual({ model: 'barrel', variant: 1 + (seed % 64), params: {} });
    expect(modelRequestOf(w, lid, content)).toEqual(r);
    expect(modelRequestOf(w, w.instantiate('plain'), content)).toEqual({ model: 'barrel', variant: 0, params: { bulge: 0.1 } });
    expect(modelRequestOf(w, w.instantiate('unapproved'), content)!.variant).toBe(0);
    expect(modelRequestOf(w, w.instantiate('file'), content)).toBeUndefined();
  });

  it('knows a prefab\'s key before load only when it does not vary', () => {
    const filled = (prefab: string) =>
      loadData(ArtModel.schema, content.prefab(prefab)!.components['ArtModel'] as never, prefab);
    expect(prefabModelRequest(filled('varied'), content)).toBeUndefined();
    expect(prefabModelRequest(filled('plain'), content)).toEqual({ model: 'barrel', variant: 0, params: { bulge: 0.1 } });
    expect(prefabModelRequest(filled('unapproved'), content)).toEqual({ model: 'crate', variant: 0, params: {} });
    expect(prefabModelRequest(filled('file'), content)).toBeUndefined();
  });
});

describe("the worker's recipe job", () => {
  const job = (entry: RecipeEntry, request: RecipeJob['request'], key?: string): RecipeJob => ({
    kind: 'recipe',
    key: key ?? requestKey(entry, bundle.directionHash, 'model', request, {}),
    entry, direction: bundle.direction,
    module: pathToFileURL(fileURLToPath(new URL(entry.module, dir))).href,
    finish: pathToFileURL(fileURLToPath(new URL(entry.finish!, dir))).href,
    request, options: {},
  });
  const serve = (j: GenJob): Promise<GenReply> => new Promise((resolve) => {
    const scope = { onmessage: null as ((e: { data: GenJob }) => void) | null, postMessage: (r: GenReply) => resolve(r) };
    serveGenerators([], scope);
    scope.onmessage!({ data: j });
  });
  const loaded = async (entry: RecipeEntry) => ({
    entry,
    module: await import(fileURLToPath(new URL(entry.module, dir))) as AssetModule,
    finish: await import(fileURLToPath(new URL(entry.finish!, dir))) as FinishModule,
  });

  it('returns the bytes artgen-generate makes for the request, under its key', async () => {
    const reply = await serve(job(varied, { variant: 5, params: { bulge: 0.15 } }));
    if (!('bytes' in reply)) throw new Error(reply.error);
    const direct = generateModel(await loaded(varied), bundle.direction, { variant: 5, params: { bulge: 0.15 } });
    expect(reply.key).toBe(direct.key);
    expect(Buffer.from(reply.bytes).equals(Buffer.from(direct.glb))).toBe(true);
    expect(reply.ms).toBeGreaterThan(0);
  });

  it('answers a refused request with the library\'s reason', async () => {
    const reply = await serve(job(plain, { variant: 3 }));
    expect('error' in reply && reply.error).toMatch(/barrel: .*refused/);
    const hoops = await serve(job(varied, { variant: 0, params: { hoops: 2 } }));
    expect('error' in hoops && hoops.error).toMatch(/hoops is not an open parameter/);
  });

  it('refuses a result whose key differs from the page\'s', async () => {
    const reply = await serve(job(plain, { variant: 0 }, 'not-the-key'));
    expect('error' in reply && reply.error).toMatch(/keyed not-the-key/);
  });
});
