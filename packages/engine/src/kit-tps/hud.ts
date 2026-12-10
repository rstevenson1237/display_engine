// The third-person HUD's values and the lock marker (docs/design/E13-third-person-kit.md section 2.4). The layout is the
// game's `hud` record; this part fills the values it names once a frame after drawing, and places a marker over the
// locked target in the ui's `world` layer. List it before the ui plugin. It reads the world and never writes it.

import { Vector3 } from 'three';
import { Transform } from '../core/index.ts';
import { type ClientPlugin, type Engine } from '../render/index.ts';
import { type UiPlugin } from '../ui/index.ts';
import { alive, Health, WorldLabel } from '../kit-common/sim/index.ts';
import { TpsEnemy, TpsPlayer } from './sim/index.ts';
import { findTpsPlayer } from './controls.ts';

export interface TpsHud extends ClientPlugin {
  /** Where the lock marker is, in CSS pixels from the canvas's top left, or null when it is hidden. */
  readonly marker: { x: number; y: number } | null;
}

/**
 * Values set: `health` (0 to 1), `hp` and `max-hp` (whole numbers), `enemies` (living enemies), `target` (the locked
 * target's label text, or empty) and `target-health` (0 to 1, or 0 with no target).
 */
export function tpsHud(ui: UiPlugin, options: { player?: number; markerHeight?: number } = {}): TpsHud {
  let marker: { x: number; y: number } | null = null;
  const at = new Vector3();
  const screen = new Vector3();
  return {
    name: 'tps-hud',
    requires: ['kit-tps'],
    get marker() { return marker === null ? null : { ...marker }; },
    client(engine: Engine) {
      let el: HTMLElement | undefined;
      return {
        frameEnd() {
          const world = engine.world;
          const player = findTpsPlayer(world, options.player ?? 0);
          const v = ui.values;
          const h = player === 0 ? undefined : world.get(player, Health);
          v.set('health', h === undefined || h.max <= 0 ? 0 : h.hp / h.max);
          v.set('hp', h === undefined ? 0 : Math.ceil(h.hp));
          v.set('max-hp', h === undefined ? 0 : Math.ceil(h.max));
          let enemies = 0;
          for (const e of world.query(TpsEnemy)) if (alive(world, e)) enemies++;
          v.set('enemies', enemies);
          const target = player === 0 ? 0 : world.get(player, TpsPlayer)!.target;
          const locked = target !== 0 && alive(world, target);
          const label = locked ? world.get(target, WorldLabel) : undefined;
          v.set('target', label === undefined || label.text === '' ? '' : ui.text(label.text));
          const th = locked ? world.get(target, Health) : undefined;
          v.set('target-health', th === undefined || th.max <= 0 ? 0 : th.hp / th.max);

          if (el === undefined) {
            const layer = ui.root.querySelector<HTMLElement>('.de-layer-world');
            if (layer !== null) {
              el = engine.canvas.ownerDocument.createElement('div');
              el.className = 'de-lock-marker';
              layer.appendChild(el);
            }
          }
          marker = null;
          if (locked && ui.state === 'play') {
            const root = engine.views.rootOf(target);
            if (root !== undefined) root.getWorldPosition(at);
            else at.copy(world.get(target, Transform)!.position);
            at.y += options.markerHeight ?? 1;
            engine.screenPoint(at, screen);
            if (screen.z > -1 && screen.z < 1) marker = { x: Math.round(screen.x), y: Math.round(screen.y) };
          }
          if (el !== undefined) {
            el.style.display = marker === null ? 'none' : '';
            if (marker !== null) { el.style.left = `${marker.x}px`; el.style.top = `${marker.y}px`; }
          }
        },
        dispose() { el?.remove(); },
      };
    },
  };
}
