// The strategy slice's controls: the client half that turns input into commands. It changes no game state itself.
// The strategy rig pans with `move` on its own. Dragging with `select` draws a box and, on release, sends the units
// whose drawn position lies inside it; `order` sends the ground point under the pointer.

import { Plane, Ray, Vector3 } from 'three';
import { type ClientPlugin, type Engine } from 'display-engine/render';
import { type InputPlugin } from 'display-engine/input';
import { MoveOrder, Select, SelectionStyle, Unit } from './sim/game.ts';
import { StrategyCameras } from './content.gen.ts';

export interface Controls extends ClientPlugin {
  /** Makes the strategy rig active. */
  start(): void;
}

export function controlsPlugin(input: InputPlugin, box: HTMLElement): Controls {
  let engine: Engine | undefined;
  let from: { x: number; y: number } | null = null;
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  const ray = new Ray();
  const hit = new Vector3();
  const screen = new Vector3();

  const rect = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const click = engine!.content.get(SelectionStyle, 'default').click;
    const r = { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
    if (r.right - r.left < click) { r.left -= click / 2; r.right += click / 2; }
    if (r.bottom - r.top < click) { r.top -= click / 2; r.bottom += click / 2; }
    return r;
  };

  return {
    name: 'rts-controls',
    requires: ['input'],
    start() { engine!.cameras.use(StrategyCameras.overview, { blend: 0 }); },
    client(e) {
      engine = e;
      return {
        frameStart() {
          const at = input.pointer;
          if (at === null) return;
          if (input.justPressed('select')) from = { ...at };
          if (from !== null) {
            const r = rect(from, at);
            Object.assign(box.style, {
              display: 'block', left: `${r.left}px`, top: `${r.top}px`,
              width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px`,
            });
          }
          if (from !== null && !input.pressed('select')) {
            const r = rect(from, at);
            const units = e.world.query(Unit).entities().filter((u) => {
              const root = e.views.rootOf(u);
              if (root === undefined) return false;
              e.screenPoint(root.position, screen);
              return screen.z >= -1 && screen.z <= 1 && screen.x >= r.left && screen.x <= r.right
                && screen.y >= r.top && screen.y <= r.bottom;
            });
            e.sim.send(Select, { units });
            from = null;
            box.style.display = 'none';
          }
          if (input.justPressed('order') && e.pointerRay(at.x, at.y, ray).intersectPlane(ground, hit) !== null) {
            e.sim.send(MoveOrder, { x: Math.round(hit.x * 1000) / 1000, z: Math.round(hit.z * 1000) / 1000 });
          }
        },
      };
    },
  };
}
