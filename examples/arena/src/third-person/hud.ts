// The HUD's values, the marker on the held target, and a flash when the player is hurt. It reads the world only.

import { type Entity } from 'display-engine/core';
import { type Engine } from 'display-engine/render';
import { type UiPlugin } from 'display-engine/ui';
import { alive, Damaged, Health, hostile, WorldLabel } from 'display-engine/kit-common/sim';
import { type TpsHud, type TpsHudOptions } from 'display-engine/contracts/third-person';
import { Vector3 } from 'three';
import { drawnAt, findPlayer } from './controls.ts';
import { Melee, TpsEnemy } from './sim/components.ts';
import { thirdPerson } from './sim/index.ts';

export function hud(ui: UiPlugin, options: TpsHudOptions = {}): TpsHud {
  const { player: number = 0, markerHeight = 1 } = options;
  let marker: { x: number; y: number } | null = null;

  return {
    name: 'tps-hud',
    requires: ['kit-tps'],
    get marker() { return marker; },
    client(engine: Engine) {
      const world = engine.world;
      let ring: HTMLElement | undefined, flash: HTMLElement | undefined;
      /** The share of its health the last blow took from `victim`, fading to 0. */
      let hurt = 0, victim: Entity = 0;
      const point = new Vector3(), screen = new Vector3();
      const make = (name: string): HTMLElement => {
        const el = engine.canvas.ownerDocument.createElement('div');
        el.className = name;
        return el;
      };
      const stop = engine.sim.on(Damaged, (ev) => {
        const h = world.get(ev.entity, Health);
        if (h === undefined || ev.entity !== findPlayer(world, number)) return;
        hurt = Math.max(hurt, ev.amount / Math.max(h.max, 1));
        victim = ev.entity;
      });

      const share = (e: Entity): number => {
        const h = world.get(e, Health);
        return h === undefined || h.max <= 0 ? 0 : Math.max(0, Math.min(1, h.hp / h.max));
      };
      const setValues = (player: Entity, held: Entity): void => {
        const h = world.get(player, Health);
        ui.values.set('health', share(player));
        ui.values.set('hp', Math.ceil(h?.hp ?? 0));
        ui.values.set('max-hp', Math.ceil(h?.max ?? 0));
        ui.values.set('target-health', share(held));
        const label = world.get(held, WorldLabel)?.text ?? '';
        ui.values.set('target', label === '' ? '' : ui.text(label));
        let enemies = 0;
        for (const e of world.query(TpsEnemy)) if (alive(world, e) && (player === 0 || hostile(world, player, e))) enemies++;
        ui.values.set('enemies', enemies);
      };
      const placeMarker = (held: Entity): void => {
        marker = null;
        if (held !== 0 && ui.state === 'play') {
          engine.screenPoint(drawnAt(engine, held, markerHeight, point), screen);
          if (screen.z > -1 && screen.z < 1) marker = { x: Math.round(screen.x), y: Math.round(screen.y) };
        }
        if (marker === null) {
          if (ring !== undefined) ring.style.display = 'none';
          return;
        }
        ring ??= make('de-lock-marker');
        // The layer exists only once the ui has started, and a redraw may have emptied it.
        const layer = ui.root.querySelector('.de-layer-world');
        if (ring.parentElement !== layer) layer?.appendChild(ring);
        ring.style.display = '';
        ring.style.left = `${marker.x}px`;
        ring.style.top = `${marker.y}px`;
      };
      const showFlash = (player: Entity, dt: number): void => {
        // A level loaded afresh has a new, unhurt player.
        if (player !== victim) hurt = 0;
        // It fades in the time that `hurt` gives a stagger.
        const fade = world.get(player, Melee)?.hurt ?? 0;
        const shown = ui.root.classList.contains('de-reduced-motion') || ui.state !== 'play' ? 0 : hurt;
        hurt = fade > 0 && hurt > 0.001 ? hurt * Math.exp((-3 * dt) / fade) : 0;
        if (flash === undefined && shown === 0) return;
        flash ??= make('de-hud-flash');
        const layer = ui.root.querySelector('.de-layer-hud');
        if (flash.parentElement === null) layer?.parentElement?.insertBefore(flash, layer);
        flash.style.opacity = shown.toFixed(3);
      };

      return {
        frameEnd(dt) {
          const player = findPlayer(world, number);
          const held = player === 0 ? 0 : thirdPerson.target(world, player);
          setValues(player, held);
          placeMarker(held);
          showFlash(player, dt);
        },
        dispose() {
          stop();
          ring?.remove();
          flash?.remove();
          marker = null;
        },
      };
    },
  };
}
