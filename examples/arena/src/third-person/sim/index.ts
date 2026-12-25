// The arena's third-person module, simulation half: what contracts/third-person/SKILL.md asks of a ThirdPersonSim.

import { Transform, type Entity, type Plugin, type World } from 'display-engine/core';
import { alive } from 'display-engine/kit-common/sim';
import {
  Dodged, MeleeAttackKind, Staggered, Struck, Swing, TpsAttack, TpsDodge, TpsJump, TpsLock, TpsMove, type ThirdPersonSim,
} from 'display-engine/contracts/third-person/sim';
import { Melee, TpsEnemy, TpsPlayer } from './components.ts';
import { alarmSystem, bodiesSystem, enemyMachine, lookSystem, turnsSystem } from './enemy.ts';
import { headingOf } from './ground.ts';
import { animateSystem, attack, fallsSystem, fighter, hitsSystem } from './melee.ts';
import { playerSystem } from './player.ts';

const content: Plugin = {
  name: 'kit-tps',
  components: [TpsPlayer, Melee, TpsEnemy],
  commands: [TpsMove, TpsJump, TpsAttack, TpsLock, TpsDodge],
  events: [Swing, Struck, Staggered, Dodged],
  kinds: [MeleeAttackKind],
};

const plugin: Plugin = {
  ...content,
  requires: ['kit-common', 'physics', 'nav', 'ai'],
  systems: [
    lookSystem, alarmSystem, turnsSystem, enemyMachine, playerSystem, bodiesSystem, hitsSystem, fallsSystem, animateSystem,
  ],
};

/** The held target. A target or a player that died since the last tick already counts as let go. */
function target(world: World, player: Entity): Entity {
  const held = world.get(player, TpsPlayer)?.target ?? 0;
  return held !== 0 && alive(world, player) && alive(world, held) && world.has(held, Transform) ? held : 0;
}

/** The heading the body faces. A fallen one keeps the heading it had. */
function facing(world: World, player: Entity): number {
  const m = world.get(player, Melee);
  return m !== undefined && m.fellAt >= 0 ? m.fellFacing : headingOf(world, player);
}

export const thirdPerson: ThirdPersonSim = {
  content, plugin, Player: TpsPlayer, Melee, Enemy: TpsEnemy, target, facing, fighter, attack,
};
