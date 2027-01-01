// The crypt with no page: the same sim plugins the page runs, for Node tests, for the page's own replay check, and for
// replaying a recording the page made (docs/design/E11-first-person-kit.md section 6).

import { createSim, type CommandRecord, type HeadlessGame, type Sim } from 'display-engine/core';
import { loadLevel, type Content } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { navPlugin } from 'display-engine/nav';
import { aiPlugin } from 'display-engine/ai';
import { audioContent } from 'display-engine/audio';
import { kitCommon } from 'display-engine/kit-common/sim';
import { effectsContent } from 'display-engine/effects/sim';
import { content } from './content.gen.ts';
import { firstPerson } from './first-person.ts';
import { crypt } from './sim/game.ts';

/** The game seed the page uses. */
export const SEED = 7;

/**
 * A sim with the page's simulation plugins and no level loaded, for restoring saves and replays into. Checks pass other
 * `game` content to load a save made before a content change.
 */
export async function createGameSim(game: Content = content): Promise<Sim> {
  return createSim({
    content: game,
    plugins: [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), audioContent, effectsContent, kitCommon, ...firstPerson.plugins, crypt],
    seed: SEED,
    tickRate: game.game.tickRate,
  });
}

/** A sim of the crypt with its start level loaded. */
export async function headlessCrypt(): Promise<Sim> {
  const sim = await createGameSim();
  loadLevel(sim.world, content.game.startLevel!);
  return sim;
}

/** How the session tool and the replay checks make this game without a page (E15 design note 3.3). */
export const HEADLESS: HeadlessGame = { id: 'crypt', seed: SEED, create: () => createGameSim() };

/** Replays a recording in a fresh sim up to `tick` and returns its state hash. */
export async function replayHash(records: readonly CommandRecord[], tick: number): Promise<string> {
  const sim = await headlessCrypt();
  sim.replay(records);
  sim.tick(tick);
  return sim.hash();
}
