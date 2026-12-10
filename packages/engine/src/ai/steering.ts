// Steering and separation (docs/design/E10-navigation-and-ai.md section 3.1). Runs between nav's `nav-follow`, which
// sets each agent's wanted velocity from its path, and `nav-move`, which applies it.

import { defineComponent, sameHypot, SpatialHash, t, Transform, type Entity, type World } from '../core/index.ts';
import { arrive, NavAgent } from '../nav/index.ts';

/** Keeps an agent apart from others and lets a crowd stop round its goal. Needs a `nav-agent`. */
export const Steering = defineComponent('Steering', {
  /** How hard neighbours push, as a fraction of the agent's speed. */
  weight: t.num(1.5),
  /** Extra metres beyond the two radii at which a neighbour starts to push. */
  range: t.num(0.3),
  /** Stop on touching a stopped agent that arrived at the same goal. */
  crowd: t.bool(true),
});

/** The spatial hash `steer` fills each tick. Kept between ticks only to reuse its memory. */
export class SteerScratch {
  hash = new SpatialHash(2);
}

/** Adds separation to `wanted`, and stops crowds at their goal. */
export function steer(world: World, scratch: SteerScratch): void {
  const agents = world.query(NavAgent, Transform).entities();
  if (agents.length === 0) return;
  let reachMax = 0;
  for (const e of agents) {
    const s = world.get(e, Steering);
    const r = world.get(e, NavAgent)!.radius;
    reachMax = Math.max(reachMax, 2 * r + (s?.range ?? 0));
  }
  const cell = Math.max(0.5, reachMax);
  if (scratch.hash.cell !== cell) scratch.hash = new SpatialHash(cell);
  const hash = scratch.hash;
  hash.clear();
  // How many agents have arrived at each goal: the next stops only inside the disc that one more would fill, so a crowd
  // fills its disc from the middle out, and a queue that touches its back far from the goal keeps walking.
  const crowds = new Map<string, number>();
  for (const e of agents) {
    const p = world.get(e, Transform)!.position;
    hash.insert(e, p.x, p.z);
    const a = world.get(e, NavAgent)!;
    if (a.arrived) {
      const key = `${a.goal.x},${a.goal.z}`;
      crowds.set(key, (crowds.get(key) ?? 0) + 1);
    }
  }
  for (const e of agents) {
    const s = world.get(e, Steering);
    if (s === undefined) continue;
    const a = world.get(e, NavAgent)!;
    if (a.replan) continue;
    // An idle agent (no goal) steps aside for agents that walk into it, or a unit standing in a doorway or beside a
    // building site would hold up everyone behind it for good. It ignores other idle agents, so a still crowd stays still.
    const idle = !a.moving && !a.arrived;
    const p = world.get(e, Transform)!.position;
    // An agent that has arrived still gives way to its neighbours, so newcomers press a crowd together instead of
    // stopping wherever they first touch it.
    const settled = !a.moving;
    let sx = 0, sz = 0;
    let stop = false;
    // The disc that the arrived agents and this one fill at the spacing separation keeps.
    const spacing = 2 * a.radius + s.range * 0.5;
    const key = `${a.goal.x},${a.goal.z}`;
    const count = (crowds.get(key) ?? 0) + 1;
    const disc = a.arrive + spacing * (Math.sqrt((count * 1.6) / Math.PI) + 0.5);
    const inDisc = sameHypot(a.goal.x - p.x, a.goal.z - p.z) <= disc;
    hash.near(p.x, p.z, reachMax, (other: Entity, d2, ox, oz) => {
      if (other === e || stop) return;
      const b = world.get(other, NavAgent)!;
      if (idle && !b.moving) return;
      const touch = a.radius + b.radius;
      const reach = touch + s.range;
      if (d2 >= reach * reach) return;
      const d = Math.sqrt(d2);
      // Stop on touching an agent that arrived at the same goal and stands between this one and the goal.
      if (!settled && s.crowd && inDisc && !b.moving && b.arrived && d <= touch + s.range * 0.5 + 0.05
        && Math.abs(b.goal.x - a.goal.x) < 1e-6 && Math.abs(b.goal.z - a.goal.z) < 1e-6
        && (ox - p.x) * (a.goal.x - p.x) + (oz - p.z) * (a.goal.z - p.z) > 0) {
        stop = true;
        return;
      }
      let nx: number, nz: number;
      if (d > 1e-6) { nx = (p.x - ox) / d; nz = (p.z - oz) / d; }
      else { nx = e < other ? 1 : -1; nz = 0; }
      // Grows from 0 at `reach` to 1 at touching, and keeps growing while they overlap.
      const push = (reach - d) / Math.max(1e-6, s.range);
      sx += nx * push;
      sz += nz * push;
    });
    if (stop) { arrive(world, e); continue; }
    a.wanted.x += sx * s.weight * a.speed;
    a.wanted.z += sz * s.weight * a.speed;
  }
}
