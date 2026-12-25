// The skirmish with no page: the same sim plugins the page runs, for Node tests, for the page's own replay check, and
// for replaying a recording the page made (docs/design/E14-strategy-kit.md section 6).

import { createSim, type CommandRecord, type HeadlessGame, type Sim } from 'display-engine/core';
import { loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { navPlugin } from 'display-engine/nav';
import { aiPlugin } from 'display-engine/ai';
import { audioContent } from 'display-engine/audio';
import { procgenContent } from 'display-engine/procgen/gen';
import { kitCommon } from 'display-engine/kit-common/sim';
import { effectsContent } from 'display-engine/effects/sim';
import { content } from './content.gen.ts';
import { opponent, strategy } from './strategy.ts';

/** The game seed the page uses. */
export const SEED = 14;

/** A sim with the page's simulation plugins and no level loaded, for restoring saves and replays into. */
export async function createGameSim(): Promise<Sim> {
  return createSim({
    content,
    plugins: [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), audioContent, procgenContent, effectsContent, kitCommon,
      strategy.plugin, opponent.plugin],
    seed: SEED,
    tickRate: content.game.tickRate,
  });
}

/** A sim of the skirmish with a level loaded: the start level unless `level` names another. */
export async function headlessSkirmish(level = content.game.startLevel!): Promise<Sim> {
  const sim = await createGameSim();
  loadLevel(sim.world, level);
  return sim;
}

/** How the session tool and the replay checks make this game without a page (E15 design note 3.3). */
export const HEADLESS: HeadlessGame = { id: 'skirmish', seed: SEED, create: createGameSim };

/** Replays a recording in a fresh sim up to `tick` and returns its state hash. */
export async function replayHash(records: readonly CommandRecord[], tick: number, level?: string): Promise<string> {
  const sim = await headlessSkirmish(level);
  sim.replay(records);
  sim.tick(tick);
  return sim.hash();
}
