// The depths with no page: the same sim plugins the page runs, for Node tests and for the page's own replay check.

import { createSim, type CommandRecord, type Sim } from 'display-engine/core';
import { loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { navPlugin } from 'display-engine/nav';
import { aiPlugin } from 'display-engine/ai';
import { audioContent } from 'display-engine/audio';
import { procgenContent } from 'display-engine/procgen/gen';
import { kitCommon } from 'display-engine/kit-common/sim';
import { kitFps } from 'display-engine/kit-fps/sim';
import { content } from './content.gen.ts';
import { depths } from './sim/game.ts';

/** The game seed the page uses. */
export const SEED = 7;

/** A sim of the depths with a level loaded: the start level unless `level` names another. */
export async function headlessDepths(level = content.game.startLevel!): Promise<Sim> {
  const sim = createSim({
    content,
    plugins: [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), audioContent, procgenContent, kitCommon,
      kitFps, depths],
    seed: SEED,
    tickRate: content.game.tickRate,
  });
  loadLevel(sim.world, level);
  return sim;
}

/** Replays a recording in a fresh sim up to `tick` and returns its state hash. */
export async function replayHash(records: readonly CommandRecord[], tick: number, level?: string): Promise<string> {
  const sim = await headlessDepths(level);
  sim.replay(records);
  sim.tick(tick);
  return sim.hash();
}
