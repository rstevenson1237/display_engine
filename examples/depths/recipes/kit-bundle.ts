// Writes public/assets/recipes/ (recipes.json and the kit's module) from image_tools' crypt-kit bench recipe, the way
// `artgen export --recipes` would for a game whose art folder held it (docs/design/E12-levels-from-maps.md section 3.2).
// The depths are a stone crypt, and the released examples' approved kit is a hospital ward, so they take the bench kit and
// approve it here; the generator's own checks, kit-seams and kit-edges among them, must all pass first. The engine's tests
// use the ward kit as released (packages/engine/src/artgen/fixtures/kit-recipes).
//
//   node examples/depths/recipes/kit-bundle.ts <image_tools checkout>

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { directionHash, GENERATION, generateModel, VERSION } from 'artgen-generate';
import { hashString } from '../../../packages/engine/src/primitives/rng.ts';

const tools = process.argv[2];
if (tools === undefined) throw new Error('usage: node examples/depths/recipes/kit-bundle.ts <image_tools checkout>');
const bench = path.join(tools, 'packages/artgen-core/bench');
const src = readFileSync(path.join(bench, 'a4/crypt-kit/base.v1.js'), 'utf8');
const brief = JSON.parse(readFileSync(path.join(bench, 'a4/crypt-kit/brief.json'), 'utf8')) as Record<string, unknown>;
// The bundle's direction is the game's: the stone-and-candle direction of bench p6.
delete brief['direction'];
const direction = JSON.parse(readFileSync(path.join(bench, 'p6/direction.json'), 'utf8')) as object;

// artgen's hash of a recipe's source: line endings do not count.
const hash = hashString(src.replace(/\r\n/g, '\n'));
const file = `modules/crypt-kit.${hash.slice(0, 8)}.js`;
const out = path.join(import.meta.dirname, '../public/assets/recipes');
mkdirSync(path.join(out, 'modules'), { recursive: true });
writeFileSync(path.join(out, file), src);
const module = await import(pathToFileURL(path.join(out, file)).href) as object;
const entry: Record<string, unknown> = {
  id: 'crypt-kit', kind: 'kit', brief, module: file, version: 'base.v1', sourceHash: hash, status: 'approved', can: ['kit'],
  params: {},
};
const made = generateModel({ entry, module } as never, direction as never) as unknown as {
  checks: { id: string; status: string }[];
  info: { height: number; bounds: unknown; clips: unknown; lods: { distance: number }[]; game: unknown; kit: unknown };
};
const failing = made.checks.filter((c) => c.status === 'fail');
if (failing.length > 0) throw new Error(`checks did not pass: ${failing.map((c) => `${c.id} ${c.status}`).join(', ')}`);
entry['model'] = {
  height: made.info.height, bounds: made.info.bounds, clips: made.info.clips, lods: made.info.lods.map((l) => l.distance),
  game: made.info.game,
};
entry['kit'] = made.info.kit;
const bundle = {
  format: 1, generator: `artgen ${VERSION}`, generation: GENERATION, direction, directionHash: directionHash(direction as never),
  recipes: { 'crypt-kit': entry },
};
writeFileSync(path.join(out, 'recipes.json'), `${JSON.stringify(bundle, null, 2)}\n`);
console.log(`wrote ${path.relative(process.cwd(), out)}: artgen ${VERSION}, generation ${GENERATION}, source ${hash}`);
