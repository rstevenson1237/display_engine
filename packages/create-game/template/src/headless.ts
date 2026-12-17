// The game with no page: the same simulation plugins the page runs, for Node tests and for replaying a bundle the
// debug panel (`?debug=1`) downloads.

import { createSim, type HeadlessGame, type Sim } from 'display-engine/core';
import { loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { content } from './content.gen.ts';
import { game } from './sim/game.ts';

/** The game seed the page uses. */
export const SEED = 1;

/** A sim with the page's simulation plugins and no level loaded. */
export async function createGameSim(): Promise<Sim> {
  return createSim({ content, plugins: [scenePlugin, await physicsPlugin(), game], seed: SEED, tickRate: content.game.tickRate });
}

/** A sim with the start level loaded. */
export async function headlessGame(): Promise<Sim> {
  const sim = await createGameSim();
  loadLevel(sim.world, content.game.startLevel!);
  return sim;
}

export const HEADLESS: HeadlessGame = { id: '{{name}}', seed: SEED, create: createGameSim };
