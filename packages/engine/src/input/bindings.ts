// The binding map (docs/design/E4-input-and-cameras.md sections 2.2 and 2.3). Once a frame it turns device state into
// named actions and axes, honouring the context stack and the player's rebinding. No browser object is touched here.

import { type DataOf } from '../core/index.ts';
import { PAD_STICKS, type PadStick } from './controls.ts';
import { type DeviceFrame } from './devices.ts';
import { ActionKind, Axis2Kind, AxisKind, InputContextKind } from './kinds.ts';

export type ContextRecord = DataOf<typeof InputContextKind.schema>;
export type ActionRecord = DataOf<typeof ActionKind.schema>;
export type AxisRecord = DataOf<typeof AxisKind.schema>;
export type Axis2Record = DataOf<typeof Axis2Kind.schema>;

/** Every input record of a game, by id. */
export interface InputRecords {
  contexts: Readonly<Record<string, ContextRecord>>;
  actions: Readonly<Record<string, ActionRecord>>;
  axes: Readonly<Record<string, AxisRecord>>;
  axes2: Readonly<Record<string, Axis2Record>>;
}

/** The controls bound to one action or axis. */
export interface Binding {
  keys: string[];
  pad: string[];
}

/** The player's changes: only the bindings that differ from the content. */
export type Overrides = Record<string, Partial<Binding>>;

export interface AxisValue {
  /** The rate from keys and pads, from -1 to 1. */
  value: number;
  /** Mouse movement since the last frame, times the axis's `scale`. */
  delta: number;
}

export interface Axis2Value {
  /** The rate from keys and pads, each from -1 to 1, y up. The pair never has length above 1. */
  x: number;
  y: number;
  /** Mouse movement since the last frame, times the axis's `scale`, y up. */
  dx: number;
  dy: number;
}

const ZERO_AXIS: AxisValue = Object.freeze({ value: 0, delta: 0 });
const ZERO_AXIS2: Axis2Value = Object.freeze({ x: 0, y: 0, dx: 0, dy: 0 });

const clamp1 = (v: number): number => Math.max(-1, Math.min(1, v));

/** A stick value past the deadzone, rescaled so it starts at 0. */
export function deadzone(v: number, zone: number): number {
  const a = Math.abs(v);
  if (a <= zone) return 0;
  return Math.sign(v) * Math.min(1, (a - zone) / (1 - zone));
}

export class InputMap {
  readonly #records: InputRecords;
  readonly #warn: (message: string) => void;
  #overrides: Overrides = {};
  #stack: string[];
  #held = new Set<string>();
  #prevHeld = new Set<string>();
  #edge = new Set<string>();
  #axes = new Map<string, AxisValue>();
  #axes2 = new Map<string, Axis2Value>();
  #fired: string[] = [];
  #toggles = new Set<string>();
  #latched = new Set<string>();

  constructor(records: InputRecords, warn: (message: string) => void = () => {}) {
    this.#records = records;
    this.#warn = warn;
    this.#stack = Object.keys(records.contexts).sort().filter((id) => records.contexts[id]!.active);
  }

  // -- Contexts -------------------------------------------------------------------------------------------------

  /** The contexts on the stack, bottom first. */
  get contexts(): readonly string[] {
    return this.#stack;
  }

  /** Puts a context on top of the stack. A context already on it moves to the top. */
  push(id: string): void {
    if (this.#records.contexts[id] === undefined) {
      throw new Error(`no input-context "${id}". Known: ${Object.keys(this.#records.contexts).join(', ') || '(none)'}`);
    }
    this.#stack = [...this.#stack.filter((c) => c !== id), id];
  }

  /** Takes a context off the stack, wherever it is. */
  pop(id: string): void {
    this.#stack = this.#stack.filter((c) => c !== id);
  }

  /** True when the context is on the stack and no context above it blocks. */
  live(id: string): boolean {
    const i = this.#stack.lastIndexOf(id);
    if (i < 0) return false;
    for (let j = i + 1; j < this.#stack.length; j++) if (this.#records.contexts[this.#stack[j]!]?.blocks) return false;
    return true;
  }

  /** True when the top live context asks for pointer lock. */
  get wantsPointerLock(): boolean {
    const top = this.#stack[this.#stack.length - 1];
    return top !== undefined && this.#records.contexts[top]!.pointerLock;
  }

  // -- Reading --------------------------------------------------------------------------------------------------

  pressed(action: string): boolean {
    return this.#held.has(action);
  }

  /** Went down since the last frame, even if it also came up. */
  justPressed(action: string): boolean {
    return this.#edge.has(action) && !this.#prevHeld.has(action);
  }

  justReleased(action: string): boolean {
    return this.#prevHeld.has(action) ? !this.#held.has(action) : this.#edge.has(action) && !this.#held.has(action);
  }

  axis(name: string): AxisValue {
    return this.#axes.get(name) ?? ZERO_AXIS;
  }

  axis2(name: string): Axis2Value {
    return this.#axes2.get(name) ?? ZERO_AXIS2;
  }

  /** The actions that went down this frame, in id order. */
  get fired(): readonly string[] {
    return this.#fired;
  }

  /** Reads one frame of devices. Call once a frame, before anything reads actions. */
  update(frame: DeviceFrame): void {
    this.#prevHeld = this.#held;
    this.#held = new Set();
    this.#edge = new Set();
    this.#fired = [];
    for (const id of Object.keys(this.#records.actions).sort()) {
      const record = this.#records.actions[id]!;
      if (!this.live(record.context)) continue;
      const b = this.bindings(id);
      const down = b.keys.some((k) => frame.down.has(k)) || b.pad.some((p) => frame.padDown.has(p));
      const went = b.keys.some((k) => frame.pressed.has(k)) || b.pad.some((p) => frame.padPressed.has(p));
      if (this.#toggles.has(id)) {
        // A toggled action latches on one press and lets go on the next (E8 design note 3).
        if (went && this.#latched.has(id)) this.#latched.delete(id);
        else if (went) this.#latched.add(id);
        if (this.#latched.has(id)) {
          this.#held.add(id);
          if (!this.#prevHeld.has(id)) this.#edge.add(id);
        }
      } else {
        if (down) this.#held.add(id);
        if (went) this.#edge.add(id);
      }
      if (this.justPressed(id)) this.#fired.push(id);
    }

    this.#axes.clear();
    for (const [id, record] of Object.entries(this.#records.axes)) {
      if (!this.live(record.context)) continue;
      const b = this.bindings(id);
      let value = 0;
      if (b.keys.length >= 2) value += (frame.down.has(b.keys[1]!) ? 1 : 0) - (frame.down.has(b.keys[0]!) ? 1 : 0);
      for (const control of b.pad) value += deadzone(padAxis(frame, control), record.deadzone);
      const raw = record.mouse === 'wheel' ? frame.wheel : record.mouse === 'x' ? frame.mouseX
        : record.mouse === 'y' ? -frame.mouseY || 0 : 0;
      this.#axes.set(id, { value: clamp1(value), delta: raw * record.scale });
    }

    this.#axes2.clear();
    for (const [id, record] of Object.entries(this.#records.axes2)) {
      if (!this.live(record.context)) continue;
      const b = this.bindings(id);
      let x = 0, y = 0;
      if (b.keys.length >= 4) {
        const at = (i: number): number => (frame.down.has(b.keys[i]!) ? 1 : 0);
        x += at(3) - at(2);
        y += at(0) - at(1);
      }
      for (const control of b.pad) {
        const [sx, sy] = padStick(frame, control as PadStick);
        const length = Math.hypot(sx, sy);
        const scaled = deadzone(length, record.deadzone);
        if (length > 0) { x += (sx / length) * scaled; y += (sy / length) * scaled; }
      }
      const length = Math.hypot(x, y);
      if (length > 1) { x /= length; y /= length; }
      const moving = record.mouse === 'move';
      this.#axes2.set(id, {
        x, y,
        dx: moving ? frame.mouseX * record.scale : 0,
        dy: moving ? -frame.mouseY * record.scale || 0 : 0,
      });
    }
  }

  /** Makes an action hold-to-use (false, the default) or press-to-toggle (true). */
  setToggle(action: string, on: boolean): void {
    if (this.#records.actions[action] === undefined) throw new Error(`no action "${action}" in the content`);
    if (on) this.#toggles.add(action);
    else { this.#toggles.delete(action); this.#latched.delete(action); }
  }

  /** The actions that toggle. */
  get toggles(): readonly string[] {
    return [...this.#toggles].sort();
  }

  // -- Rebinding ------------------------------------------------------------------------------------------------

  /** The controls bound to an action or axis now, with the player's changes. */
  bindings(name: string): Binding {
    const record = this.#record(name);
    const over = this.#overrides[name];
    return { keys: [...(over?.keys ?? record.keys)], pad: [...(over?.pad ?? record.pad)] };
  }

  /** Puts `control` in slot `slot` of an action's or axis's `keys` or `pad`. A slot past the end appends. */
  rebind(name: string, device: 'keys' | 'pad', slot: number, control: string): void {
    const kind = this.#kindOf(name);
    const field = kind.schema[device].info.item!;
    if (!field.info.values!.includes(control)) {
      throw new Error(`${name}: "${control}" is not a control for ${device} of ${kind.name}`);
    }
    const list = this.bindings(name)[device];
    list[Math.max(0, Math.min(slot, list.length))] = control;
    const defaults = this.#record(name)[device];
    const over = { ...this.#overrides[name] };
    if (list.length === defaults.length && list.every((c, i) => c === defaults[i])) delete over[device];
    else over[device] = list;
    if (Object.keys(over).length === 0) delete this.#overrides[name];
    else this.#overrides[name] = over;
  }

  /** The player's changes, for saving. */
  overrides(): Overrides {
    return structuredClone(this.#overrides);
  }

  /** Takes saved changes. A name the content no longer has is dropped with a warning. */
  loadOverrides(saved: Overrides): void {
    this.#overrides = {};
    for (const [name, over] of Object.entries(saved)) {
      if (!this.#has(name)) {
        this.#warn(`input: the saved bindings name "${name}", which the content no longer has; dropped`);
        continue;
      }
      const clean: Partial<Binding> = {};
      if (Array.isArray(over.keys)) clean.keys = over.keys.filter((k) => typeof k === 'string');
      if (Array.isArray(over.pad)) clean.pad = over.pad.filter((p) => typeof p === 'string');
      this.#overrides[name] = clean;
    }
  }

  /** Forgets the player's changes. */
  reset(): void {
    this.#overrides = {};
  }

  #has(name: string): boolean {
    const r = this.#records;
    return r.actions[name] !== undefined || r.axes[name] !== undefined || r.axes2[name] !== undefined;
  }

  #kindOf(name: string): typeof ActionKind | typeof AxisKind | typeof Axis2Kind {
    const r = this.#records;
    if (r.actions[name] !== undefined) return ActionKind;
    if (r.axes[name] !== undefined) return AxisKind;
    if (r.axes2[name] !== undefined) return Axis2Kind;
    throw new Error(`no action, axis or axis2 "${name}" in the content`);
  }

  #record(name: string): Binding {
    const r = this.#records;
    const record = r.actions[name] ?? r.axes[name] ?? r.axes2[name];
    if (record === undefined) throw new Error(`no action, axis or axis2 "${name}" in the content`);
    return record;
  }
}

function padAxis(frame: DeviceFrame, control: string): number {
  const pad = frame.pad;
  if (pad === undefined) return 0;
  switch (control) {
    case 'LeftStickX': return pad.axes[0] ?? 0;
    case 'LeftStickY': return -(pad.axes[1] ?? 0);
    case 'RightStickX': return pad.axes[2] ?? 0;
    case 'RightStickY': return -(pad.axes[3] ?? 0);
    case 'LeftTrigger': return pad.buttons[6] ?? 0;
    case 'RightTrigger': return pad.buttons[7] ?? 0;
    default: return 0;
  }
}

function padStick(frame: DeviceFrame, control: PadStick): [number, number] {
  const pad = frame.pad;
  if (pad === undefined) return [0, 0];
  if (control === 'DPad') {
    const b = (i: number): number => ((pad.buttons[i] ?? 0) > 0.5 ? 1 : 0);
    return [b(15) - b(14), b(12) - b(13)];
  }
  const [ix, iy] = PAD_STICKS[control];
  return [pad.axes[ix] ?? 0, -(pad.axes[iy] ?? 0)];
}
