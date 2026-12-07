// The input module's browser half (docs/design/E4-input-and-cameras.md sections 2.2 and 2.4): listeners that write
// into the device state, gamepad polling, pointer lock and focus loss. Covered by the browser checks.

import { MOUSE_BUTTONS } from './controls.ts';
import { type Devices } from './devices.ts';

export interface BrowserInputOptions {
  /** The canvas: mouse buttons, the wheel and pointer lock are read on it. */
  canvas: HTMLCanvasElement;
  devices: Devices;
  /** True for a key code some binding uses, so the page does not also scroll or type with it. */
  isBound(code: string): boolean;
  /** True while the top live context asks for pointer lock. */
  wantsPointerLock(): boolean;
  /** Told about every control that goes down, for `capture`. */
  onControl(control: string): void;
}

/** Elements where typing belongs to the page, not the game. */
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (el === null || typeof el.tagName !== 'string') return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/** Attaches the listeners. Returns a function that removes them and releases pointer lock. */
export function attachBrowserInput(options: BrowserInputOptions): () => void {
  const { canvas, devices } = options;
  const doc = canvas.ownerDocument;
  const win = doc.defaultView ?? globalThis as unknown as Window;

  const keydown = (e: KeyboardEvent): void => {
    if (isTyping(e.target)) return;
    if (options.isBound(e.code)) e.preventDefault();
    if (e.repeat) return;
    devices.keyDown(e.code);
    options.onControl(e.code);
  };
  const keyup = (e: KeyboardEvent): void => { devices.keyUp(e.code); };
  const place = (e: MouseEvent): void => {
    if (doc.pointerLockElement === canvas) return;
    const box = canvas.getBoundingClientRect();
    devices.pointerAt(e.clientX - box.left, e.clientY - box.top);
  };
  const mousedown = (e: MouseEvent): void => {
    const name = MOUSE_BUTTONS[e.button];
    if (name === undefined) return;
    place(e);
    devices.keyDown(name);
    options.onControl(name);
    if (options.wantsPointerLock() && doc.pointerLockElement !== canvas) {
      // Chromium returns a promise that rejects when the page may not lock yet; that is not an error for the game.
      const result = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      result?.catch?.(() => {});
    }
  };
  const mouseup = (e: MouseEvent): void => {
    place(e);
    const name = MOUSE_BUTTONS[e.button];
    if (name !== undefined) devices.keyUp(name);
  };
  const mousemove = (e: MouseEvent): void => {
    devices.mouseMove(e.movementX, e.movementY);
    place(e);
  };
  const wheel = (e: WheelEvent): void => {
    e.preventDefault();
    // Lines and pages become pixels at the browsers' usual sizes.
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 800 : 1;
    devices.wheel(e.deltaY * unit);
  };
  const contextmenu = (e: Event): void => { e.preventDefault(); };
  const blur = (): void => { devices.releaseAll(); };
  const visibility = (): void => { if (doc.visibilityState === 'hidden') devices.releaseAll(); };

  win.addEventListener('keydown', keydown);
  win.addEventListener('keyup', keyup);
  canvas.addEventListener('mousedown', mousedown);
  win.addEventListener('mouseup', mouseup);
  win.addEventListener('mousemove', mousemove);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('contextmenu', contextmenu);
  win.addEventListener('blur', blur);
  doc.addEventListener('visibilitychange', visibility);

  return () => {
    win.removeEventListener('keydown', keydown);
    win.removeEventListener('keyup', keyup);
    canvas.removeEventListener('mousedown', mousedown);
    win.removeEventListener('mouseup', mouseup);
    win.removeEventListener('mousemove', mousemove);
    canvas.removeEventListener('wheel', wheel);
    canvas.removeEventListener('contextmenu', contextmenu);
    win.removeEventListener('blur', blur);
    doc.removeEventListener('visibilitychange', visibility);
    if (doc.pointerLockElement === canvas) doc.exitPointerLock();
  };
}

/** Polls the gamepads, where the browser has them. */
export function pollPads(devices: Devices): void {
  const nav = globalThis.navigator as Navigator | undefined;
  if (nav?.getGamepads === undefined) return;
  const pads = nav.getGamepads().map((p) => (p === null || !p.connected ? null : {
    buttons: p.buttons.map((b) => b.value),
    axes: p.axes,
  }));
  devices.setPads(pads);
}
