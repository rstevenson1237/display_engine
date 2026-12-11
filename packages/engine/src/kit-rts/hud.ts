// The strategy HUD (docs/design/E14-strategy-kit.md section 3): values for the game's `hud` record, the selection box,
// and the command card: a button for each type the selection can train or build, with its name, cost and key,
// disabled while the side cannot pay. A click asks the controls for what the type's key does. List it before the ui
// plugin. It reads the world and never writes it.

import { type ClientPlugin, type Engine } from '../render/index.ts';
import { type UiPlugin } from '../ui/index.ts';
import { alive } from '../kit-common/sim/index.ts';
import { Producer, RtsBuilding, RtsResourceKind, RtsSide, RtsTypeKind, RtsUnit } from './sim/components.ts';
import { canAfford, limitOf, sideEntity, sideOf, stockOf, typeOf, usedLimit } from './sim/common.ts';
import { selectionTypes, type RtsControls } from './controls.ts';

export interface RtsHud extends ClientPlugin {
  /** The command card's buttons now, for checks: type, label, enabled. */
  card(): { type: string; text: string; enabled: boolean }[];
}

/**
 * Values set: one per `rts-resource` id (the side's stock, whole), `units` and `limit`, `selected` (count),
 * `selected-name` (the type's text, with the count when more than one), `queue` (the first selected producer's queue
 * length) and `progress` (0 to 1, its head).
 */
export function rtsHud(ui: UiPlugin, controls: RtsControls): RtsHud {
  let card: { type: string; text: string; enabled: boolean }[] = [];
  return {
    name: 'rts-hud',
    requires: ['kit-rts'],
    card: () => card.map((c) => ({ ...c })),
    client(engine: Engine) {
      const doc = engine.canvas.ownerDocument;
      let panel: HTMLElement | undefined;
      let box: HTMLElement | undefined;
      let shownKey = '';
      const buttons = new Map<string, HTMLButtonElement>();

      const make = (): void => {
        const layer = ui.root.querySelector<HTMLElement>('.de-layer-hud');
        if (layer === null) return;
        panel = doc.createElement('div');
        panel.className = 'de-rts-card';
        // One row of buttons above the HUD's bottom cells, wrapping rather than reaching under the bottom corners'
        // cells (the selection's name and the minimap). The buttons are not HUD cells: those are placed absolutely,
        // which would stack every button on the same spot.
        Object.assign(panel.style, {
          position: 'absolute', left: '50%', bottom: '2.6em', transform: 'translateX(-50%)', display: 'flex',
          flexWrap: 'wrap', justifyContent: 'center', gap: '0.4em', maxWidth: '50%', width: 'max-content',
          pointerEvents: 'auto',
        });
        layer.appendChild(panel);
        box = doc.createElement('div');
        box.className = 'de-rts-box';
        Object.assign(box.style, {
          position: 'absolute', display: 'none', border: '1px solid var(--ui-focus, #8fd0ff)',
          background: 'rgba(143, 208, 255, 0.12)', pointerEvents: 'none',
        });
        (ui.root.querySelector<HTMLElement>('.de-layer-world') ?? layer).appendChild(box);
      };

      return {
        frameEnd() {
          const world = engine.world;
          const content = engine.content;
          const team = controls.team;
          const v = ui.values;
          for (const id of content.ids(RtsResourceKind)) v.set(id, Math.floor(stockOf(world, team, id) + 1e-6));
          v.set('units', team === '' ? 0 : usedLimit(world, team));
          v.set('limit', world.get(sideEntity(world, team), RtsSide)?.limit ?? 0);
          const selection = controls.selection.filter((e) => alive(world, e));
          v.set('selected', selection.length);
          const first = selection[0];
          const typeId = first === undefined ? '' : world.get(first, RtsUnit)?.type ?? world.get(first, RtsBuilding)?.type ?? '';
          const t = typeOf(world, typeId);
          const name = t === undefined || t.text === '' ? '' : ui.text(t.text);
          v.set('selected-name', selection.length > 1 ? `${selection.length} × ${name}` : name);
          const producer = selection.find((e) => world.has(e, Producer) && sideOf(world, e) === team);
          const p = producer === undefined ? undefined : world.get(producer, Producer)!;
          v.set('queue', p?.queue.length ?? 0);
          const head = p?.queue[0] === undefined ? undefined : typeOf(world, p.queue[0]);
          v.set('progress', p === undefined || head === undefined ? 0 : Math.min(1, p.progress / Math.max(1e-6, head.time)));

          if (panel === undefined) make();
          if (panel === undefined || box === undefined) return;
          const b = controls.box;
          box.style.display = b === null ? 'none' : '';
          if (b !== null) Object.assign(box.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.right - b.left}px`, height: `${b.bottom - b.top}px` });

          const playing = ui.state === 'play';
          panel.style.display = playing ? 'flex' : 'none';
          const { train, build } = selectionTypes(world, team, selection);
          const types = [...train, ...build.filter((x) => !train.includes(x))];
          const key = types.join(',');
          if (key !== shownKey) {
            shownKey = key;
            panel.replaceChildren();
            buttons.clear();
            for (const type of types) {
              const el = doc.createElement('button');
              el.className = 'de-rts-button';
              Object.assign(el.style, { whiteSpace: 'nowrap', background: 'var(--ui-panel)' });
              el.dataset['type'] = type;
              el.addEventListener('mousedown', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
              el.addEventListener('click', (ev) => { ev.preventDefault(); controls.request({ kind: 'type', type }); });
              panel.appendChild(el);
              buttons.set(type, el);
            }
          }
          card = [];
          for (const [type, el] of buttons) {
            const r = content.get(RtsTypeKind, type);
            const cost = r.costs.map((c) => `${c.amount} ${content.has(RtsResourceKind, c.resource) && content.get(RtsResourceKind, c.resource).text !== ''
              ? ui.text(content.get(RtsResourceKind, c.resource).text) : c.resource}`).join(', ');
            const side = world.get(sideEntity(world, team), RtsSide);
            const room = side === undefined || usedLimit(world, team) + limitOf(world, type) <= side.limit;
            const enabled = canAfford(world, team, type) && room;
            const key = controls.keyOf(r.action);
            const text = `${r.text === '' ? type : ui.text(r.text)} (${cost})${key === '' ? '' : ` [${key}]`}`;
            if (el.textContent !== text) el.textContent = text;
            el.disabled = !enabled;
            el.style.opacity = enabled ? '1' : '0.5';
            card.push({ type, text, enabled });
          }
        },
        dispose() {
          panel?.remove();
          box?.remove();
        },
      };
    },
  };
}
