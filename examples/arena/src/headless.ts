// The arena with no page: the same sim plugins the page runs, for Node tests, for the page's own replay check, and for
// replaying a recording the page made (docs/design/E13-third-person-kit.md section 5).

import { createSim, type CommandRecord, type Sim } from 'display-engine/core';
import { loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { navPlugin } from 'display-engine/nav';
import { aiPlugin } from 'display-engine/ai';
import { audioContent } from 'display-engine/audio';
import { kitCommon } from 'display-engine/kit-common/sim';
import { kitTps } from 'display-engine/kit-tps/sim';
import { content } from './content.gen.ts';
import { arena } from './sim/game.ts';

/** The game seed the page uses. */
export const SEED = 13;

/** A sim of the arena with its start level loaded. */
export async function headlessArena(): Promise<Sim> {
  const sim = createSim({
    content,
    plugins: [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), audioContent, kitCommon, kitTps, arena],
    seed: SEED,
    tickRate: content.game.tickRate,
  });
  loadLevel(sim.world, content.game.startLevel!);
  return sim;
}

/** Replays a recording in a fresh sim up to `tick` and returns its state hash. */
export async function replayHash(records: readonly CommandRecord[], tick: number): Promise<string> {
  const sim = await headlessArena();
  sim.replay(records);
  sim.tick(tick);
  return sim.hash();
}
