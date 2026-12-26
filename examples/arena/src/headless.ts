// The arena with no page: the same sim plugins the page runs, for Node tests, for the page's own replay check, and for
// replaying a recording the page made (docs/design/E13-third-person-kit.md section 5).

import { createSim, type CommandRecord, type HeadlessGame, type Sim } from 'display-engine/core';
import { loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { navPlugin } from 'display-engine/nav';
import { aiPlugin } from 'display-engine/ai';
import { audioContent } from 'display-engine/audio';
import { kitCommon } from 'display-engine/kit-common/sim';
import { effectsContent } from 'display-engine/effects/sim';
import { content } from './content.gen.ts';
import { banners } from './sim/banner.ts';
import { thirdPerson } from './third-person.ts';

/** The game seed the page uses. */
export const SEED = 13;

/** A sim with the page's simulation plugins and no level loaded, for restoring saves and replays into. */
export async function createGameSim(): Promise<Sim> {
  return createSim({
    content,
    plugins: [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), audioContent, effectsContent, kitCommon, thirdPerson.plugin, banners],
    seed: SEED,
    tickRate: content.game.tickRate,
  });
}

/** A sim of the arena with its start level loaded. */
export async function headlessArena(): Promise<Sim> {
  const sim = await createGameSim();
  loadLevel(sim.world, content.game.startLevel!);
  return sim;
}

/** How the session tool and the replay checks make this game without a page (E15 design note 3.3). */
export const HEADLESS: HeadlessGame = { id: 'arena', seed: SEED, create: createGameSim };

/** Replays a recording in a fresh sim up to `tick` and returns its state hash. */
export async function replayHash(records: readonly CommandRecord[], tick: number): Promise<string> {
  const sim = await headlessArena();
  sim.replay(records);
  sim.tick(tick);
  return sim.hash();
}
