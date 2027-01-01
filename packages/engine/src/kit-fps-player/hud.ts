// The first-person HUD's values (docs/design/E11-first-person-kit.md section 3.3). The layout is the game's `hud`
// record; this part fills the values it names, once a frame after drawing, and flashes the HUD layer when the player
// is hurt. List it before the ui plugin, so the HUD shows the frame just drawn. It reads the world and never writes it.

import { type Engine } from '../render/index.ts';
import { type UiPlugin } from '../ui/index.ts';
import { alive, ammoOf, Armed, carriedWeapons, Collector, Damaged, Health, hostile, WeaponKind } from '../kit-common/sim/index.ts';
import { type FpsHud, type FpsHudOptions } from '../contracts/fps-player/view.ts';
import { Brain } from '../ai/index.ts';
import { findPlayer } from './controls.ts';

export type { FpsHud };

/**
 * Values set: `health` (0 to 1), `hp` and `max-hp` (whole numbers), `ammo` (a number, or ∞ for no limit), `enemies`
 * (the living with a `brain` that are hostile to the player), `items` (the item names, each the text `item-<id>`, joined by commas) and `has-<item>` (1 or 0)
 * for each item the player holds, `weapon` (the weapon in hand: its `text`, or its id) and `weapons` (how many it
 * carries).
 */
export function fpsHud(ui: UiPlugin, options: FpsHudOptions = {}): FpsHud {
  let flash = 0;
  return {
    name: 'fps-hud',
    requires: ['fps-player'],
    get flash() { return Math.round(flash * 1000) / 1000; },
    client(engine: Engine) {
      let flashEl: HTMLElement | undefined;
      let player = 0;
      const stop = engine.sim.on(Damaged, (e) => { if (e.entity === player && player !== 0) flash = 1; });
      return {
        frameEnd(dt) {
          const world = engine.world;
          player = findPlayer(world, options.player ?? 0);
          const v = ui.values;
          const h = player === 0 ? undefined : world.get(player, Health);
          v.set('health', h === undefined || h.max <= 0 ? 0 : h.hp / h.max);
          v.set('hp', h === undefined ? 0 : Math.ceil(h.hp));
          v.set('max-hp', h === undefined ? 0 : Math.ceil(h.max));
          const ammo = player === 0 ? 0 : ammoOf(world, player);
          v.set('ammo', ammo < 0 ? '∞' : ammo);
          const held = player === 0 ? undefined : world.get(player, Armed);
          const record = held === undefined || held.weapon === '' ? undefined : engine.content.get(WeaponKind, held.weapon);
          v.set('weapon', record === undefined ? '' : record.text === '' ? held!.weapon : ui.text(record.text));
          v.set('weapons', player === 0 ? 0 : carriedWeapons(world, player).length);
          let enemies = 0;
          for (const e of world.query(Brain)) if (alive(world, e) && hostile(world, player, e)) enemies++;
          v.set('enemies', enemies);
          const items = player === 0 ? [] : world.get(player, Collector)?.items ?? [];
          v.set('items', items.map((i) => ui.text(`item-${i}`)).join(', '));
          for (const i of items) v.set(`has-${i}`, 1);
          // The flash: a layer over the HUD that fades out over a third of a second, unless motion is reduced.
          flash = Math.max(0, flash - dt / 0.35);
          if (flashEl === undefined) {
            const hud = ui.root.querySelector<HTMLElement>('.de-layer-hud');
            if (hud !== null) {
              flashEl = engine.canvas.ownerDocument.createElement('div');
              flashEl.className = 'de-hud-flash';
              hud.parentElement!.insertBefore(flashEl, hud);
            }
          }
          if (flashEl !== undefined) {
            const reduced = ui.root.classList.contains('de-reduced-motion');
            flashEl.style.opacity = reduced ? '0' : (flash * 0.35).toFixed(3);
          }
        },
        dispose() {
          stop();
          flashEl?.remove();
        },
      };
    },
  };
}
