// The strategy controls (docs/design/E14-strategy-kit.md section 3): selection, control groups, orders from the mouse
// and keys, and placing buildings. Selection and groups are the page's own state; every command names its units. It
// changes no game state itself: it sends commands in `frameStart`, before the frame's ticks.

import { Vector3 } from 'three';
import { Transform, type Entity, type World } from '../core/index.ts';
import { type ClientPlugin, type Engine } from '../render/index.ts';
import { type InputPlugin } from '../input/index.ts';
import { controlLabel } from '../ui/index.ts';
import { alive, hostile } from '../kit-common/sim/index.ts';
import {
  Builder, Producer, RtsBuild, RtsBuilding, RtsControlsKind, RtsOrder, RtsTrain, RtsTypeKind, RtsUnit,
} from './sim/components.ts';
import { sideOf, teamOfPlayer } from './sim/common.ts';
import { canPlace } from './sim/economy.ts';
import { exploredBy, visibleTo } from './sim/fog.ts';
import { drawnAt, groundPoint, pick, type Picked } from './ground.ts';

export type ControlMode = { kind: 'normal' } | { kind: 'attack-move' } | { kind: 'place'; type: string };

export interface RtsControlsOptions {
  /** The command player the controls send as. Default 0. */
  player?: number;
  /** The strategy camera rig to make active. Default: the first `strategy-camera`. */
  camera?: string;
}

/** A command the HUD or the minimap asks for; done in the next `frameStart`. */
export type ControlRequest =
  | { kind: 'type'; type: string }
  | { kind: 'focus'; x: number; z: number }
  | { kind: 'order'; x: number; z: number };

export interface RtsControls extends ClientPlugin {
  /** Makes the strategy rig active, looking at `focus` (or the player's first building, or first unit). */
  start(focus?: { x: number; z: number }): void;
  /** The team the player controls, or ''. */
  readonly team: string;
  /** The selection, in the order it was made. */
  readonly selection: readonly Entity[];
  readonly groups: ReadonlyMap<number, readonly Entity[]>;
  readonly mode: ControlMode;
  /** What the pointer is over. */
  readonly hover: Picked | null;
  /** The selection box in CSS pixels while dragging. */
  readonly box: { left: number; top: number; right: number; bottom: number } | null;
  /** The building being placed, where, and whether it may stand there. */
  readonly ghost: { type: string; x: number; y: number; z: number; ok: boolean } | null;
  /** Asks for a command; the HUD's buttons and the minimap use it. */
  request(r: ControlRequest): void;
  /** True when an enemy entity may be shown to the player (it stands where the player sees). */
  shown(e: Entity): boolean;
  /** The first key bound to an input action, as the controls screen shows it ('' when unbound). */
  keyOf(action: string): string;
}

/** The types the selection can train (own finished producers) or build (own builders). */
export function selectionTypes(world: World, team: string, selection: readonly Entity[]): { train: string[]; build: string[] } {
  const train: string[] = [], build: string[] = [];
  for (const e of selection) {
    if (!alive(world, e) || sideOf(world, e) !== team) continue;
    const p = world.get(e, Producer);
    if (p !== undefined && world.get(e, RtsBuilding)?.done !== false) for (const t of p.types) if (!train.includes(t)) train.push(t);
    const b = world.get(e, Builder);
    if (b !== undefined) for (const t of b.types) if (!build.includes(t)) build.push(t);
  }
  return { train, build };
}

export function rtsControls(input: InputPlugin, options: RtsControlsOptions = {}): RtsControls {
  const player = options.player ?? 0;
  let engine: Engine | undefined;
  let team = '';
  let selection: Entity[] = [];
  const groups = new Map<number, Entity[]>();
  let mode: ControlMode = { kind: 'normal' };
  let hover: Picked | null = null;
  let from: { x: number; y: number } | null = null;
  let box: RtsControls['box'] = null;
  let ghost: RtsControls['ghost'] = null;
  const requests: ControlRequest[] = [];
  let clock = 0;
  let lastGroup = { key: -1, at: -Infinity };
  const g = new Vector3();
  const screen = new Vector3();
  const at = new Vector3();

  const world = (): World => engine!.world;
  const settings = () => {
    const c = engine!.content;
    return c.get(RtsControlsKind, c.ids(RtsControlsKind).includes('default') ? 'default' : c.ids(RtsControlsKind)[0]!);
  };
  const own = (e: Entity): boolean => alive(world(), e) && sideOf(world(), e) === team;
  const shown = (e: Entity): boolean => {
    const w = world();
    const side = sideOf(w, e);
    if (team === '' || side === team || side === '') return true;
    const p = w.get(e, Transform)?.position;
    if (p === undefined) return true;
    // Enemy units show where the player sees now; enemy buildings once the player has seen where they stand.
    return w.has(e, RtsUnit) ? visibleTo(w, team, p.x, p.z) : exploredBy(w, team, p.x, p.z);
  };
  const ownUnits = (): Entity[] => selection.filter((e) => own(e) && world().has(e, RtsUnit));
  const send = (type: typeof RtsOrder | typeof RtsTrain | typeof RtsBuild, data: object): void =>
    engine!.sim.send(type as typeof RtsOrder, data as never, { player });

  const order = (o: { order: string; x?: number; z?: number; target?: Entity; units?: Entity[] }): void => {
    const units = o.units ?? ownUnits();
    if (units.length === 0) return;
    const r = (n: number) => Math.round(n * 1000) / 1000;
    send(RtsOrder, { units, order: o.order, x: r(o.x ?? 0), z: r(o.z ?? 0), target: o.target ?? 0,
      queue: input.pressed(settings().queue) } as never);
  };

  /** The right button, or the minimap's: the order the place suggests. */
  const contextOrder = (x: number, z: number, target: Picked | null): void => {
    const w = world();
    const units = ownUnits();
    if (units.length === 0) {
      // One own producer selected: set its rally point.
      const producers = selection.filter((e) => own(e) && w.has(e, Producer));
      if (producers.length > 0) send(RtsOrder, { units: producers, order: 'rally', x, z } as never);
      return;
    }
    if (target !== null && alive(w, target.entity)) {
      const t = target.entity;
      if (target.kind === 'node') return order({ order: 'gather', target: t, x, z });
      if (sideOf(w, t) !== team && units.some((u) => hostile(w, u, t)) && shown(t)) return order({ order: 'attack', target: t, x, z });
      if (sideOf(w, t) === team && w.get(t, RtsBuilding)?.done === false) return order({ order: 'build', target: t, x, z });
    }
    order({ order: 'move', x, z });
  };

  const typeAction = (type: string): void => {
    const w = world();
    const { train, build } = selectionTypes(w, team, selection);
    if (train.includes(type)) {
      // The producer offering it with the shortest queue.
      const producers = selection.filter((e) => own(e) && w.get(e, Producer)?.types.includes(type) === true);
      producers.sort((a, b) => w.get(a, Producer)!.queue.length - w.get(b, Producer)!.queue.length || a - b);
      if (producers[0] !== undefined) send(RtsTrain, { building: producers[0], type } as never);
      return;
    }
    if (build.includes(type)) mode = { kind: 'place', type };
  };

  return {
    name: 'rts-controls',
    requires: ['input', 'kit-rts'],
    get team() { return team; },
    get selection() { return selection; },
    get groups() { return groups; },
    get mode() { return mode; },
    get hover() { return hover; },
    get box() { return box; },
    get ghost() { return ghost; },
    request(r) { requests.push(r); },
    shown,
    keyOf(action) { return action === '' ? '' : controlLabel(input.bindings(action).keys[0] ?? ''); },
    start(focus) {
      const e = engine!;
      team = teamOfPlayer(e.world, player);
      selection = [];
      groups.clear();
      mode = { kind: 'normal' };
      const content = e.content;
      const id = options.camera ?? content.ids('strategy-camera')[0];
      if (id === undefined) return;
      e.cameras.reset(id);
      e.cameras.use(id, { blend: 0 });
      let f = focus;
      if (f === undefined) {
        const first = [...e.world.query(RtsBuilding, Transform), ...e.world.query(RtsUnit, Transform)].find((x) => own(x));
        if (first !== undefined) { const p = e.world.get(first, Transform)!.position; f = { x: p.x, z: p.z }; }
      }
      if (f !== undefined) e.cameras.focusOn(at.set(f.x, 0, f.z));
    },
    client(e) {
      engine = e;
      // Edge panning reads where the pointer is; once it leaves the page it must stop, so the page says so.
      const doc = e.canvas.ownerDocument;
      let outside = false;
      const leave = (ev: MouseEvent): void => { if (ev.relatedTarget === null) outside = true; };
      const enter = (): void => { outside = false; };
      doc.addEventListener('mouseout', leave);
      doc.addEventListener('mousemove', enter);
      return {
        dispose() {
          doc.removeEventListener('mouseout', leave);
          doc.removeEventListener('mousemove', enter);
        },
        // A loaded save or a replay brings other entities: the selection and the groups named the old ones (E15).
        restored() {
          team = teamOfPlayer(e.world, player);
          selection = [];
          groups.clear();
          mode = { kind: 'normal' };
        },
        frameStart(dt) {
          clock += dt;
          const w = e.world;
          selection = selection.filter((x) => w.isAlive(x) && alive(w, x));
          if (team === '' || e.paused) { from = null; box = null; ghost = null; return; }
          const s = settings();
          const pointer = input.pointer;
          hover = pointer === null ? null : pick(e, pointer.x, pointer.y, shown);
          // Edge panning: the pointer resting within `edge` pixels of the view's side moves the camera that way.
          if (s.edge > 0 && pointer !== null && !outside && from === null) {
            const r = e.canvas.getBoundingClientRect();
            const ex = pointer.x <= s.edge ? -1 : pointer.x >= r.width - s.edge ? 1 : 0;
            const ey = pointer.y <= s.edge ? 1 : pointer.y >= r.height - s.edge ? -1 : 0;
            if ((ex !== 0 || ey !== 0) && pointer.x >= 0 && pointer.y >= 0 && pointer.x <= r.width && pointer.y <= r.height) {
              e.cameras.nudge(ex, ey);
            }
          }

          for (const r of requests.splice(0)) {
            if (r.kind === 'type') typeAction(r.type);
            else if (r.kind === 'focus') e.cameras.focusOn(at.set(r.x, 0, r.z));
            else contextOrder(r.x, r.z, null);
          }

          if (input.justPressed(s.cancel)) mode = { kind: 'normal' };
          if (input.justPressed(s.attackMove) && ownUnits().length > 0) mode = { kind: 'attack-move' };
          if (input.justPressed(s.stop)) order({ order: 'stop' });
          if (input.justPressed(s.hold)) order({ order: 'hold' });
          s.groups.forEach((action, k) => {
            if (!input.justPressed(action)) return;
            if (input.pressed(s.groupSet)) { groups.set(k, [...selection]); return; }
            const list = (groups.get(k) ?? []).filter((x) => alive(w, x));
            if (list.length === 0) return;
            selection = list;
            if (lastGroup.key === k && clock - lastGroup.at <= s.twice) {
              let cx = 0, cz = 0, n = 0;
              for (const x of list) if (drawnAt(e, x, at) !== null) { cx += at.x; cz += at.z; n++; }
              if (n > 0) e.cameras.focusOn(at.set(cx / n, 0, cz / n));
            }
            lastGroup = { key: k, at: clock };
          });
          const content = e.content;
          for (const type of content.ids(RtsTypeKind)) {
            const action = content.get(RtsTypeKind, type).action;
            if (action !== '' && input.justPressed(action)) typeAction(type);
          }

          // The placement ghost follows the pointer.
          ghost = null;
          if (mode.kind === 'place' && pointer !== null && groundPoint(e, pointer.x, pointer.y, g) !== null) {
            const spot = canPlace(w, mode.type, g.x, g.z);
            ghost = spot.ok ? { type: mode.type, x: spot.x, y: spot.y, z: spot.z, ok: true }
              : { type: mode.type, x: Math.round(g.x), y: g.y, z: Math.round(g.z), ok: false };
          }

          if (input.justPressed(s.order) && pointer !== null) {
            if (mode.kind !== 'normal') mode = { kind: 'normal' };
            else if (groundPoint(e, pointer.x, pointer.y, g) !== null) contextOrder(g.x, g.z, hover);
          }

          if (input.justPressed(s.select) && pointer !== null) {
            if (mode.kind === 'attack-move') {
              if (groundPoint(e, pointer.x, pointer.y, g) !== null) order({ order: 'attack-move', x: g.x, z: g.z });
              if (!input.pressed(s.queue)) mode = { kind: 'normal' };
              return;
            }
            if (mode.kind === 'place') {
              if (ghost !== null && ghost.ok) {
                const type = mode.type;
                const builders = selection.filter((x) => own(x) && w.get(x, Builder)?.types.includes(type) === true);
                send(RtsBuild, { units: builders, type, x: ghost.x, z: ghost.z, queue: input.pressed(s.queue) } as never);
                if (!input.pressed(s.queue)) mode = { kind: 'normal' };
              }
              return;
            }
            from = { x: pointer.x, y: pointer.y };
          }
          if (from !== null && pointer !== null) {
            box = {
              left: Math.min(from.x, pointer.x), top: Math.min(from.y, pointer.y),
              right: Math.max(from.x, pointer.x), bottom: Math.max(from.y, pointer.y),
            };
          }
          if (from !== null && !input.pressed(s.select)) {
            const b = box ?? { left: from.x, top: from.y, right: from.x, bottom: from.y };
            const adding = input.pressed(s.add);
            if (b.right - b.left < s.click && b.bottom - b.top < s.click) {
              // A click: what is under it, or with `add` held, add it to (or take it from) the selection.
              const picked = hover?.kind === 'node' ? null : hover;
              if (adding && picked !== null && own(picked.entity) && w.has(picked.entity, RtsUnit)) {
                selection = selection.includes(picked.entity) ? selection.filter((x) => x !== picked.entity)
                  : [...ownUnits(), picked.entity];
              } else if (!adding) {
                selection = picked === null ? [] : [picked.entity];
              }
            } else {
              const inBox = w.query(RtsUnit).entities().filter((x) => {
                if (!own(x) || drawnAt(e, x, at) === null) return false;
                at.y += w.get(x, RtsUnit)!.height / 2;
                e.screenPoint(at, screen);
                return screen.z >= -1 && screen.z <= 1 && screen.x >= b.left && screen.x <= b.right
                  && screen.y >= b.top && screen.y <= b.bottom;
              });
              selection = adding ? [...new Set([...ownUnits(), ...inBox])] : inBox;
            }
            from = null;
            box = null;
          }
        },
      };
    },
  };
}

