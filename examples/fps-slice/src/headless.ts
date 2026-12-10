// The fps-slice with no page: the same sim plugins the page runs, for the replay checks and for replaying a bundle the
// page made (docs/design/E15-save-load-replay.md section 3.3).

import { createSim, type HeadlessGame, type Sim } from 'display-engine/core';
import { loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { content } from './content.gen.ts';
import { game } from './sim/game.ts';

/** The game seed the page uses. */
export const SEED = 1;

/** A sim with the page's simulation plugins and no level loaded, for restoring saves and replays into. */
export async function createGameSim(): Promise<Sim> {
  return createSim({ content, plugins: [scenePlugin, await physicsPlugin(), game], seed: SEED, tickRate: content.game.tickRate });
}

/** A sim with the start level loaded. */
export async function headlessGame(): Promise<Sim> {
  const sim = await createGameSim();
  loadLevel(sim.world, content.game.startLevel!);
  return sim;
}

/** How the session tool and the replay checks make this game without a page (E15 design note 3.3). */
export const HEADLESS: HeadlessGame = { id: 'fps-slice', seed: SEED, create: createGameSim };
