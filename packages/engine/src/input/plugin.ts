// inputPlugin (docs/design/E4-input-and-cameras.md section 2.2): the input module as a client plugin. It brings the
// input kinds, reads devices at the start of each frame, and is the engine's source of named input for camera rigs.
// List it before any plugin whose client part reads it.

import { type DataOf, type Kind, type Schema } from '../core/index.ts';
import { type Content } from '../content/index.ts';
import { type ClientPart, type ClientPlugin, type Engine } from '../render/index.ts';
import { InputMap, type AxisValue, type Axis2Value, type Binding, type InputRecords } from './bindings.ts';
import { attachBrowserInput, pollPads } from './browser.ts';
import { Devices } from './devices.ts';
import { ActionKind, Axis2Kind, AxisKind, INPUT_KINDS, InputContextKind } from './kinds.ts';
import { storageKey, storageStore, type BindingStore } from './store.ts';

export interface InputOptions {
  /** Where rebinding is saved. Default `localStorage` under `display-engine:<game title>:bindings`. */
  store?: BindingStore;
}

/** The input plugin, which is also how game code reads input once the engine is made. */
export interface InputPlugin extends ClientPlugin {
  /** The device state; checks and tools may feed it directly. */
  readonly devices: Devices;
  pressed(action: string): boolean;
  justPressed(action: string): boolean;
  justReleased(action: string): boolean;
  axis(name: string): AxisValue;
  axis2(name: string): Axis2Value;
  /** Actions that went down this frame. */
  readonly fired: readonly string[];
  push(context: string): void;
  pop(context: string): void;
  readonly contexts: readonly string[];
  /** True while the canvas holds pointer lock. */
  readonly locked: boolean;
  /**
   * Where the pointer was over the canvas at the start of this frame, in CSS pixels from its top left corner, or null
   * before the mouse first moved over the page. Pass it to `engine.pointerRay` to find what is under it.
   */
  readonly pointer: { readonly x: number; readonly y: number } | null;
  bindings(name: string): Binding;
  rebind(name: string, device: 'keys' | 'pad', slot: number, control: string): void;
  resetBindings(): void;
  /** Makes an action press-to-toggle instead of hold-to-use (accessibility, E8 design note 3). Not saved here. */
  setToggle(action: string, on: boolean): void;
  /** Resolves with the next control pressed, for a rebinding screen. */
  capture(): Promise<string>;
}

/** Every input record in the content, by id. */
export function inputRecords(content: Content): InputRecords {
  const all = <S extends Schema>(kind: Kind<S>): Record<string, DataOf<S>> =>
    Object.fromEntries(content.ids(kind).map((id) => [id, content.get(kind, id)]));
  return { contexts: all(InputContextKind), actions: all(ActionKind), axes: all(AxisKind), axes2: all(Axis2Kind) };
}

export function inputPlugin(options: InputOptions = {}): InputPlugin {
  const devices = new Devices();
  let map: InputMap | undefined;
  let store: BindingStore | undefined;
  let canvas: HTMLCanvasElement | undefined;
  let waiting: ((control: string) => void)[] = [];
  let pointer: { readonly x: number; readonly y: number } | null = null;

  const need = (): InputMap => {
    if (map === undefined) throw new Error('input: the engine has not started yet; read input once createEngine returns');
    return map;
  };
  const save = (): void => { store?.save(need().overrides()); };
  const control = (name: string): void => {
    const list = waiting;
    waiting = [];
    for (const resolve of list) resolve(name);
  };

  const client = (engine: Engine): ClientPart => {
    const warn = (m: string): void => engine.assets.warnOnce(`input:${m}`, m);
    map = new InputMap(inputRecords(engine.content), warn);
    store = options.store ?? storageStore(globalThis.localStorage, storageKey(engine.content.game.title), warn);
    const saved = store.load();
    if (saved !== undefined) map.loadOverrides(saved);
    canvas = engine.canvas;
    const bound = (code: string): boolean => {
      const m = need();
      const r = inputRecords(engine.content);
      return [...Object.keys(r.actions), ...Object.keys(r.axes), ...Object.keys(r.axes2)]
        .some((name) => m.bindings(name).keys.includes(code));
    };
    const detach = attachBrowserInput({
      canvas, devices, isBound: bound, wantsPointerLock: () => need().wantsPointerLock, onControl: control,
    });
    return {
      controls: { axis: (n) => need().axis(n), axis2: (n) => need().axis2(n) },
      frameStart() {
        pollPads(devices);
        const frame = devices.frame();
        for (const p of frame.padPressed) control(p);
        need().update(frame);
        pointer = frame.pointer;
        const doc = canvas?.ownerDocument;
        if (doc !== undefined && doc.pointerLockElement === canvas && !need().wantsPointerLock) doc.exitPointerLock();
      },
      dispose() {
        detach();
        map = undefined;
      },
    };
  };

  return {
    name: 'input',
    kinds: INPUT_KINDS,
    client,
    devices,
    pressed: (a) => need().pressed(a),
    justPressed: (a) => need().justPressed(a),
    justReleased: (a) => need().justReleased(a),
    axis: (n) => need().axis(n),
    axis2: (n) => need().axis2(n),
    get fired() { return need().fired; },
    push: (c) => need().push(c),
    pop: (c) => need().pop(c),
    get contexts() { return need().contexts; },
    get pointer() { return pointer; },
    get locked() { return canvas !== undefined && canvas.ownerDocument.pointerLockElement === canvas; },
    bindings: (n) => need().bindings(n),
    rebind(name, device, slot, c) { need().rebind(name, device, slot, c); save(); },
    resetBindings() { need().reset(); save(); },
    setToggle: (a, on) => need().setToggle(a, on),
    capture: () => new Promise((resolve) => { waiting.push(resolve); }),
  };
}
