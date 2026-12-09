// The patrol level's guard (docs/design/E10-navigation-and-ai.md section 5): a state machine on the nav mesh. It walks
// its points in turn, waiting at each; chases what it sees; and goes back to its rounds when it has lost sight of its
// target for `give-up` seconds. Every number is in KDL.

import { Vector3 } from 'three';
import { defineComponent, t, Transform, type Entity, type Plugin, type World } from 'display-engine/core';
import { NavAgent, setGoal, stopAgent } from 'display-engine/nav';
import { defineMachine, Sight, type MachineContext } from 'display-engine/ai';

export const GuardPost = defineComponent('GuardPost', {
  points: t.list(t.vec3(), { each: 'point' }),
  /** Seconds at each point. */
  wait: t.num(1),
  /** Seconds out of sight before the guard goes back to its rounds. */
  giveUp: t.num(2),
  /** How near the guard comes to what it chases, in metres. */
  chaseArrive: t.num(1),
  next: t.int(0).state(),
  waitLeft: t.num(0).state(),
  target: t.entity(),
  unseen: t.num(0).state(),
  /** Seconds until the chase goal is set again. */
  retarget: t.num(0).state(),
});

const post = (c: MachineContext) => c.world.get(c.entity, GuardPost)!;
const seen = (world: World, e: Entity): Entity => world.get(e, Sight)?.seen[0] ?? 0;

function walkTo(c: MachineContext, point: Vector3, arrive: number): void {
  const agent = c.world.get(c.entity, NavAgent)!;
  agent.arrive = arrive;
  setGoal(c.world, c.entity, point);
}

export const guardMachine = defineMachine('guard', {
  initial: 'patrol',
  states: {
    patrol: {
      enter(c) {
        const p = post(c);
        p.waitLeft = 0;
        if (p.points.length > 0) walkTo(c, p.points[p.next % p.points.length]!, 0.3);
      },
      tick(c) {
        const p = post(c);
        const target = seen(c.world, c.entity);
        if (target !== 0) { p.target = target; return 'chase'; }
        const agent = c.world.get(c.entity, NavAgent)!;
        if (agent.moving || p.points.length === 0) return undefined;
        if (p.waitLeft <= 0 && agent.arrived) { p.waitLeft = p.wait; agent.arrived = false; return undefined; }
        p.waitLeft -= c.dt;
        if (p.waitLeft <= 0) {
          p.next = (p.next + 1) % p.points.length;
          walkTo(c, p.points[p.next]!, 0.3);
        }
        return undefined;
      },
    },
    chase: {
      enter(c) {
        const p = post(c);
        p.unseen = 0;
        p.retarget = 0;
      },
      tick(c) {
        const p = post(c);
        const now = seen(c.world, c.entity);
        if (now !== 0) { p.target = now; p.unseen = 0; } else p.unseen += c.dt;
        if (p.unseen >= p.giveUp || !c.world.isAlive(p.target)) return 'patrol';
        p.retarget -= c.dt;
        if (p.retarget <= 0) {
          p.retarget = 0.5;
          const at = c.world.get(p.target, Transform)?.position;
          if (at !== undefined) walkTo(c, at, p.chaseArrive);
        }
        return undefined;
      },
      exit(c) {
        stopAgent(c.world, c.entity);
      },
    },
  },
});

/** The guard's component and machine: a plugin of its own, since only sims with nav and ai can run it. */
export const guards: Plugin = {
  name: 'sandbox-guards',
  requires: ['nav', 'ai'],
  components: [GuardPost],
  systems: [guardMachine],
};
