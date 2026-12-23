// The worker side of the pool (E7 design note 3.4). A worker entry calls `serveGenerators` with the generators it can
// run; the engine's own entry is worker.ts. A game with its own generators writes an entry of its own:
//
//   import { serveGenerators } from 'display-engine/procgen/serve';
//   import { ENGINE_GENERATORS } from 'display-engine/procgen/gen';
//   serveGenerators([...ENGINE_GENERATORS, MyGen]);

import { loadData, type Generator } from '../core/index.ts';
import { checkRequest, renderSound } from '../audio/render.ts';
import { encodeResult } from './gen/codec.ts';
import { type GenJob, type GenReply, type RecipeJob } from './pool.ts';

interface WorkerScope {
  onmessage: ((event: { data: GenJob }) => void) | null;
  postMessage(message: GenReply, transfer?: Transferable[]): void;
}

type ArtgenModels = typeof import('artgen-generate/models');

/**
 * Runs a recipe job (E7 design note 9): imports `artgen-generate`'s model entry and the recipe's modules once each, and
 * generates the `.glb`. The library is imported only when a recipe job comes, so a worker that only runs generators
 * never loads it.
 */
function recipeRunner(): (job: RecipeJob) => Promise<GenReply> {
  let lib: Promise<ArtgenModels> | undefined;
  const modules = new Map<string, Promise<unknown>>();
  const load = (url: string): Promise<unknown> => {
    let m = modules.get(url);
    if (m === undefined) {
      m = import(/* @vite-ignore */ url);
      modules.set(url, m);
    }
    return m;
  };
  return async (job) => {
    lib ??= import('artgen-generate/models');
    const { generateModel } = await lib;
    const [module, finish] = await Promise.all([load(job.module), job.finish === undefined ? undefined : load(job.finish)]);
    const start = performance.now();
    const recipe = { entry: job.entry, module, ...(finish === undefined ? {} : { finish }) } as Parameters<typeof generateModel>[0];
    const r = generateModel(recipe, job.direction as Parameters<typeof generateModel>[1], job.request, job.options);
    if (r.key !== job.key) throw new Error(`the worker made key ${r.key} for a request the page keyed ${job.key}`);
    const glb = r.glb;
    const bytes = (glb.byteOffset === 0 && glb.byteLength === glb.buffer.byteLength ? glb.buffer : glb.slice().buffer) as ArrayBuffer;
    const failed = r.checks.filter((c) => c.status === 'fail').map((c) => `check ${c.id} failed: ${c.detail}`);
    return { key: job.key, bytes, ms: performance.now() - start, ...(failed.length > 0 ? { warnings: failed } : {}) };
  };
}

/** Answers the pool's jobs with these generators, recipe jobs with `artgen-generate` and sound jobs with audio's synth. */
export function serveGenerators(generators: readonly Generator<any, any>[], scope?: WorkerScope): void {
  const byName = new Map(generators.map((g) => [g.name, g]));
  const self = scope ?? (globalThis as unknown as WorkerScope);
  const recipe = recipeRunner();
  self.onmessage = (event) => {
    const job = event.data;
    if (job.kind === 'recipe') {
      recipe(job).then(
        (reply) => self.postMessage(reply, 'bytes' in reply ? [reply.bytes] : []),
        (err: unknown) => self.postMessage({ key: job.key, error: err instanceof Error ? err.message : String(err) }),
      );
      return;
    }
    try {
      if (job.kind === 'sound') {
        const start = performance.now();
        const bytes = renderSound(job.sound).buffer;
        self.postMessage({ key: job.key, bytes, ms: performance.now() - start }, [bytes]);
        return;
      }
      if (job.kind === 'sound-check') {
        const start = performance.now();
        const bytes = new TextEncoder().encode(JSON.stringify(checkRequest(job.sound))).buffer;
        self.postMessage({ key: job.key, bytes, ms: performance.now() - start }, [bytes]);
        return;
      }
      const g = byName.get(job.generator);
      if (g?.generate === undefined) throw new Error(`this worker has no generator "${job.generator}"`);
      const start = performance.now();
      const settings = loadData(g.schema, job.settings, `generate "${job.generator}"`);
      const bytes = encodeResult(g.generate(settings, job.seed));
      self.postMessage({ key: job.key, bytes, ms: performance.now() - start }, [bytes]);
    } catch (err) {
      self.postMessage({ key: job.key, error: err instanceof Error ? err.message : String(err) });
    }
  };
}
