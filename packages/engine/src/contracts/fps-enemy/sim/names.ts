// The names every first-person enemy module shares (docs/design/E33-first-person-modules.md): the KDL fields of the contract
// in packages/engine/contracts/fps-enemy/SKILL.md, and the shape of a module. How a module keeps its own state is its own
// business.

import { t, type Component, type Plugin } from '../../../core/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

/** The contract's version. It rises when a module that passed the checks before may no longer pass. */
export const FPS_ENEMY_CONTRACT = 1;

/** What KDL may set on `fps-enemy`, an enemy with `brain "fps-enemy"`. A module adds its own `.state()` fields after these. */
export const FPS_ENEMY_FIELDS = {
  /** Metres from its target it attacks within; 0 takes 0.9 of its weapon's range. */
  attackRange: t.num(0),
  /** Seconds out of sight before it gives up the chase. */
  giveUp: t.num(4),
  /** Seconds between new chase goals. */
  repath: t.num(0.5),
  /** Each shot turns by up to this from the line to the target. */
  aimError: t.angle(deg(3)),
  /** Idle enemies of its team within this many metres join its chase. */
  alert: t.num(8),
};

/** An enemy module. It has no page half. */
export interface FpsEnemySim {
  /** The component, for `content.config.ts`. */
  content: Plugin;
  /** The same with the systems, for a sim or a page. It is named `fps-enemy` in either form. */
  plugin: Plugin;
  /** The component, for queries: `fps-enemy`. */
  Enemy: Component<any>;
}
