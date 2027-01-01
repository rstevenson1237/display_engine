// The depths with no page: the same sim plugins the page runs, for Node tests and for the page's own replay check.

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
import { firstPerson } from './first-person.ts';
import { depths } from './sim/game.ts';

/** The game seed the page uses. */
export const SEED = 7;

/** A sim with the page's simulation plugins and no level loaded, for restoring saves and replays into. */
export async function createGameSim(): Promise<Sim> {
  return createSim({
    content,
    plugins: [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), audioContent, procgenContent, effectsContent, kitCommon,
      ...firstPerson.plugins, depths],
    seed: SEED,
    tickRate: content.game.tickRate,
  });
}

/** A sim of the depths with a level loaded: the start level unless `level` names another. */
export async function headlessDepths(level = content.game.startLevel!): Promise<Sim> {
  const sim = await createGameSim();
  loadLevel(sim.world, level);
  return sim;
}

/** How the session tool and the replay checks make this game without a page (E15 design note 3.3). */
export const HEADLESS: HeadlessGame = { id: 'depths', seed: SEED, create: createGameSim };

/** Replays a recording in a fresh sim up to `tick` and returns its state hash. */
export async function replayHash(records: readonly CommandRecord[], tick: number, level?: string): Promise<string> {
  const sim = await headlessDepths(level);
  sim.replay(records);
  sim.tick(tick);
  return sim.hash();
}
