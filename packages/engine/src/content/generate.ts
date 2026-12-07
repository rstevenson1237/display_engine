// Running a level's generators (docs/design/E7-generation.md section 3.2). The sim can always run a generator itself;
// the client only runs them early and puts the results in `Generated`, which the sim reads first. A result depends only
// on its request, so where it was made never changes the game, and the store is not saved.

import {
  canonicalJson, defineResource, fnv64, loadData, saveData, seedFor, type DataOf, type GenerateContext, type Generator,
  type Registry, type Schema, type World,
} from '../core/index.ts';
import { type Content, contentOf } from './store.ts';

/** The results store: request key to result. Not saved; rebuilt after a restore. */
export const Generated = defineResource('Generated', () => new Map<string, unknown>());

/** One runnable request of a level. */
export interface GenerateRequest {
  readonly generator: Generator;
  /** Settings in memory units, defaults filled. */
  readonly settings: DataOf<Schema>;
  readonly seed: number;
  readonly key: string;
  readonly index: number;
  readonly level: string;
}

/** The key of a request: the hash of the generator name, its version, every setting (defaults filled) and the seed. */
export function requestKey(name: string, version: number, settingsJson: unknown, seed: number): string {
  return fnv64(canonicalJson([name, version, settingsJson, seed >>> 0]));
}

/**
 * Every runnable request of a level, in file order. A `seed` setting fixes the seed; otherwise it comes from the game
 * seed, the level and the request's index. Requests whose generator has no `generate` are left out.
 */
export function levelRequests(content: Content, registry: Registry, gameSeed: number, level: string): GenerateRequest[] {
  const record = content.level(level);
  if (record === undefined) return [];
  const out: GenerateRequest[] = [];
  record.generate.forEach((g, index) => {
    const generator = registry.generators.get(g.generator);
    if (generator?.generate === undefined) return;
    const path = `level ${level}: generate "${g.generator}"`;
    const settings = loadData(generator.schema, g.settings, path) as DataOf<Schema>;
    const fixed = (settings as Record<string, unknown>)['seed'];
    const seed = typeof fixed === 'number' ? fixed >>> 0 : seedFor(gameSeed, 'generate', level, index);
    const key = requestKey(generator.name, generator.version, saveData(generator.schema, settings, path), seed);
    out.push({ generator, settings, seed, key, index, level });
  });
  return out;
}

/** How many requests the sim had to generate itself, rather than finding in the store. For checks and the client. */
export const GenerateStats = defineResource('GenerateStats', () => ({ inSim: 0, failed: 0 }));

/** The stored result of a request, or runs the generator and stores it. `undefined` when the generator threw. */
export function resultOf(world: World, request: GenerateRequest): unknown {
  const store = world.resource(Generated);
  if (store.has(request.key)) return store.get(request.key);
  try {
    const result = request.generator.generate!(request.settings, request.seed);
    store.set(request.key, result);
    world.resource(GenerateStats).inSim += 1;
    return result;
  } catch (err) {
    world.resource(GenerateStats).failed += 1;
    const why = err instanceof Error ? err.message : String(err);
    console.warn(`level ${request.level}: generate "${request.generator.name}" (key ${request.key}) failed, so the level`
      + ` loads without it: ${why}`);
    return undefined;
  }
}

const contextOf = (r: GenerateRequest): GenerateContext => ({ level: r.level, index: r.index, key: r.key, seed: r.seed });

function requestsNow(world: World, level: string): GenerateRequest[] {
  const { content, registry } = contentOf(world);
  return levelRequests(content, registry, world.seed, level);
}

/** Drops every stored result the level does not use, so the store holds one level's results. */
function keepOnly(world: World, requests: readonly GenerateRequest[]): void {
  const keep = new Set(requests.map((r) => r.key));
  const store = world.resource(Generated);
  for (const key of [...store.keys()]) if (!keep.has(key)) store.delete(key);
}

/** Runs a level's generators as it loads: result, then `place`, then `publish`, for each request in file order. */
export function runLevelGenerators(world: World, level: string): void {
  const requests = requestsNow(world, level);
  keepOnly(world, requests);
  for (const r of requests) {
    const result = resultOf(world, r);
    if (result === undefined) continue;
    r.generator.place?.(world, result, r.settings, contextOf(r));
    r.generator.publish?.(world, result, r.settings, contextOf(r));
  }
}

/** After a restore: the current level's results and `publish`, with no `place`, since the save holds the entities. */
export function republishLevel(world: World, level: string): void {
  if (level === '') return;
  const requests = requestsNow(world, level);
  keepOnly(world, requests);
  for (const r of requests) {
    const result = resultOf(world, r);
    if (result !== undefined) r.generator.publish?.(world, result, r.settings, contextOf(r));
  }
}
