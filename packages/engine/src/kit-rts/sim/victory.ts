// Defeat and victory (docs/design/E14-strategy-kit.md section 2.4): a side is defeated with its last building, or with
// its last unit and building (`lose="everything"`); when one side is left the match is over and `match-over` names it.

import { defineSystem, type World } from '../../core/index.ts';
import { LevelLoaded } from '../../content/index.ts';
import { alive } from '../../kit-common/sim/index.ts';
import { MatchOver, RtsBuilding, RtsMatch, RtsSide, RtsUnit, SideDefeated } from './components.ts';
import { sideOf } from './common.ts';

/** How many living units and buildings each team has. */
export function forces(world: World): Map<string, { units: number; buildings: number }> {
  const out = new Map<string, { units: number; buildings: number }>();
  const row = (team: string) => {
    let r = out.get(team);
    if (r === undefined) { r = { units: 0, buildings: 0 }; out.set(team, r); }
    return r;
  };
  for (const e of world.query(RtsUnit)) if (alive(world, e)) row(sideOf(world, e)).units++;
  for (const e of world.query(RtsBuilding)) if (alive(world, e)) row(sideOf(world, e)).buildings++;
  return out;
}

export const rtsVictorySystem = defineSystem({
  name: 'rts-victory',
  stage: 'after',
  after: ['rts-fog'],
  run(world) {
    const match = world.resource(RtsMatch);
    if (world.events(LevelLoaded).length > 0) { match.over = false; match.winner = ''; }
    const sides = world.query(RtsSide).entities();
    if (sides.length === 0) return;
    const counts = forces(world);
    for (const e of sides) {
      const s = world.get(e, RtsSide)!;
      if (s.defeated) continue;
      const c = counts.get(s.team) ?? { units: 0, buildings: 0 };
      const lost = s.lose === 'buildings' ? c.buildings === 0 : c.units === 0 && c.buildings === 0;
      if (!lost) continue;
      s.defeated = true;
      world.emit(SideDefeated, { side: s.team });
    }
    if (match.over || sides.length < 2) return;
    const left = sides.map((e) => world.get(e, RtsSide)!).filter((s) => !s.defeated);
    if (left.length > 1) return;
    match.over = true;
    match.winner = left[0]?.team ?? '';
    world.emit(MatchOver, { winner: match.winner });
  },
});
