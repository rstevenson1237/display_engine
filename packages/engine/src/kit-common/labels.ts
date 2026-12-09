// Labels over characters (docs/design/E11-first-person-kit.md section 2.3), which E8 and E10 left open: a text and a
// health bar over each entity with a `world-label`, in the ui's `world` layer. It reads the world and never writes it.

import { Vector3 } from 'three';
import { Transform, type Entity } from '../core/index.ts';
import { type ClientPlugin, type Engine } from '../render/index.ts';
import { type UiPlugin } from '../ui/index.ts';
import { PhysicsRef } from '../physics/index.ts';
import { Health, WorldLabel } from './sim/index.ts';

export interface WorldLabelsOptions {
  ui: UiPlugin;
  /** Hide a label whose entity a solid hides from the camera, with a physics ray. Default true. */
  occlude?: boolean;
}

/** One label on the page, for checks. */
export interface LabelInfo {
  entity: Entity;
  text: string;
  visible: boolean;
  /** CSS pixels from the canvas's top left, where the label's bottom middle sits. */
  x: number;
  y: number;
  /** The bar's fill, 0 to 1, or null without a bar. */
  bar: number | null;
}

export interface WorldLabels extends ClientPlugin {
  /** Every label on the page now. */
  list(): LabelInfo[];
}

interface Shown {
  el: HTMLElement;
  text: HTMLElement;
  fill: HTMLElement | undefined;
  info: LabelInfo;
}

/** Draws the world labels; list it after the ui plugin. */
export function worldLabels(options: WorldLabelsOptions): WorldLabels {
  const shown = new Map<Entity, Shown>();
  const at = new Vector3();
  const screen = new Vector3();

  return {
    name: 'world-labels',
    list: () => [...shown.values()].map((s) => ({ ...s.info })),
    client(engine: Engine) {
      const layer = (): HTMLElement | null => options.ui.root.querySelector<HTMLElement>('.de-layer-world');
      const make = (e: Entity, bar: boolean): Shown => {
        const doc = engine.canvas.ownerDocument;
        const el = doc.createElement('div');
        el.className = 'de-world-label';
        const text = doc.createElement('div');
        el.appendChild(text);
        let fill: HTMLElement | undefined;
        if (bar) {
          const outer = doc.createElement('div');
          outer.className = 'de-bar';
          fill = doc.createElement('div');
          outer.appendChild(fill);
          el.appendChild(outer);
        }
        layer()?.appendChild(el);
        return { el, text, fill, info: { entity: e, text: '', visible: false, x: 0, y: 0, bar: bar ? 1 : null } };
      };
      const occlude = options.occlude ?? true;
      const dir = new Vector3();
      /** True when a solid other than the entity stands between the label's point and the camera. */
      const hidden = (e: Entity, distance: number): boolean => {
        if (!occlude || distance < 1e-3) return false;
        const physics = engine.world.resource(PhysicsRef).physics;
        if (physics === undefined) return false;
        // From the label toward the camera, which sits inside the player's own body: a hit near the camera's end is
        // that body.
        dir.subVectors(engine.view.position, at).normalize();
        const hit = physics.ray(at, dir, distance);
        return hit !== null && hit.entity !== e && hit.distance < distance - 0.5;
      };
      return {
        frameEnd() {
          const world = engine.world;
          const seen = new Set<Entity>();
          const camera = engine.view.position;
          const playing = options.ui.state === 'play' || options.ui.state === 'pause' || options.ui.state === 'boot';
          for (const e of world.query(WorldLabel, Transform)) {
            const label = world.get(e, WorldLabel)!;
            seen.add(e);
            let s = shown.get(e);
            if (s === undefined) shown.set(e, (s = make(e, label.bar)));
            const root = engine.views.rootOf(e);
            if (root !== undefined) root.getWorldPosition(at);
            else at.copy(world.get(e, Transform)!.position);
            at.y += label.height;
            const health = world.get(e, Health);
            engine.screenPoint(at, screen);
            const distance = at.distanceTo(camera);
            const visible = playing && health?.dead !== true && screen.z > -1 && screen.z < 1
              && distance <= label.range && !hidden(e, distance);
            s.info.visible = visible;
            s.el.style.display = visible ? '' : 'none';
            if (!visible) continue;
            s.info.x = Math.round(screen.x);
            s.info.y = Math.round(screen.y);
            s.el.style.left = `${s.info.x}px`;
            s.el.style.top = `${s.info.y}px`;
            const text = label.text === '' ? '' : options.ui.text(label.text);
            if (text !== s.info.text) { s.text.textContent = text; s.info.text = text; }
            if (s.fill !== undefined && health !== undefined) {
              const fraction = health.max > 0 ? Math.max(0, Math.min(1, health.hp / health.max)) : 0;
              s.info.bar = fraction;
              s.fill.style.width = `${(fraction * 100).toFixed(1)}%`;
            }
          }
          for (const [e, s] of shown) {
            if (seen.has(e)) continue;
            s.el.remove();
            shown.delete(e);
          }
        },
        dispose() {
          for (const s of shown.values()) s.el.remove();
          shown.clear();
        },
      };
    },
  };
}
