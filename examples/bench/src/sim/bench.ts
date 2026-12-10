// The benchmark's records and its one system (docs/design/E16-effects-and-performance.md section 4). Every number the
// bench runs with is in content/bench.kdl.

import { defineComponent, defineKind, defineSystem, sameCos, sameSin, setYaw, t, Transform, type Plugin } from 'display-engine/core';

/** One scene of the run: a level, drawn at each quality in turn. Scenes run in `order`. */
export const BenchSceneKind = defineKind('bench-scene', {
  level: t.ref('level'),
  order: t.int(0),
  qualities: t.list(t.ref('quality'), { each: 'quality' }),
  /** What the scene measures, printed with its numbers. */
  note: t.str(''),
});

/** How long each scene and quality is drawn: frames thrown away first, then frames timed. */
export const BenchSettingsKind = defineKind('bench-settings', {
  warmup: t.int(60),
  frames: t.int(240),
});

/** Walks a circle of `radius` round where it started, at `speed` metres a second, facing the way it goes. */
export const Marcher = defineComponent('Marcher', {
  radius: t.num(3),
  speed: t.num(1.5),
  angle: t.num(0).state(),
  centre: t.vec3().state(),
  started: t.bool(false).state(),
});

export const marchSystem = defineSystem({
  name: 'march',
  stage: 'step',
  run(world, dt) {
    for (const e of world.query(Marcher, Transform)) {
      const m = world.get(e, Marcher)!;
      const tr = world.get(e, Transform)!;
      if (!m.started) {
        m.started = true;
        m.centre.copy(tr.position);
        m.centre.x -= m.radius;
      }
      m.angle += (m.speed / Math.max(0.1, m.radius)) * dt;
      tr.position.set(m.centre.x + sameCos(m.angle) * m.radius, tr.position.y, m.centre.z + sameSin(m.angle) * m.radius);
      // Heading along the circle: the tangent, a quarter turn on from the radius.
      setYaw(tr.rotation, -m.angle);
    }
  },
});

/** The bench's records and the marching system. */
export const bench: Plugin = {
  name: 'bench',
  components: [Marcher],
  kinds: [BenchSceneKind, BenchSettingsKind],
  systems: [marchSystem],
};
