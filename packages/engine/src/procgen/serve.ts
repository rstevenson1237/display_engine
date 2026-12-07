// The worker side of the pool (E7 design note 3.4). A worker entry calls `serveGenerators` with the generators it can
// run; the engine's own entry is worker.ts. A game with its own generators writes an entry of its own:
//
//   import { serveGenerators } from 'display-engine/procgen/serve';
//   import { ENGINE_GENERATORS } from 'display-engine/procgen/gen';
//   serveGenerators([...ENGINE_GENERATORS, MyGen]);

import { loadData, type Generator } from '../core/index.ts';
import { encodeResult } from './gen/codec.ts';
import { type GenJob, type GenReply } from './pool.ts';

interface WorkerScope {
  onmessage: ((event: { data: GenJob }) => void) | null;
  postMessage(message: GenReply, transfer?: Transferable[]): void;
}

/** Answers the pool's jobs with these generators. */
export function serveGenerators(generators: readonly Generator<any, any>[], scope?: WorkerScope): void {
  const byName = new Map(generators.map((g) => [g.name, g]));
  const self = scope ?? (globalThis as unknown as WorkerScope);
  self.onmessage = (event) => {
    const job = event.data;
    const g = byName.get(job.generator);
    try {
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
