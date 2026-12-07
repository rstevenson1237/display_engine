// Device state (docs/design/E4-input-and-cameras.md section 2.2). Browser listeners write into it as events arrive;
// once a frame, `frame()` hands over a snapshot and starts counting again. It touches no browser object, so Node tests
// drive it directly.

import { PAD_BUTTONS } from './controls.ts';

/** One gamepad as the browser reports it: button values from 0 to 1, and axes from -1 to 1. */
export interface PadState {
  readonly buttons: readonly number[];
  readonly axes: readonly number[];
}

/** What the devices did since the last frame. */
export interface DeviceFrame {
  /** Keys and mouse buttons held now. */
  readonly down: ReadonlySet<string>;
  /** Keys and mouse buttons that went down since the last frame, even if they also came up. */
  readonly pressed: ReadonlySet<string>;
  /** Pad buttons held now on any pad, by name. */
  readonly padDown: ReadonlySet<string>;
  /** Pad buttons that went down since the last frame. */
  readonly padPressed: ReadonlySet<string>;
  /** Mouse movement since the last frame in pixels, x right and y down as the browser gives them. */
  readonly mouseX: number;
  readonly mouseY: number;
  /** Wheel movement since the last frame, positive away from the screen's top as `WheelEvent.deltaY` gives it. */
  readonly wheel: number;
  /** The first connected pad, or none. */
  readonly pad: PadState | undefined;
  /**
   * Where the pointer is over the canvas, in CSS pixels from its top left corner, or null before the mouse first moves
   * over the page. It can lie outside the canvas. Under pointer lock it stays where the lock began (E6 findings).
   */
  readonly pointer: { readonly x: number; readonly y: number } | null;
}

/** A pad button counts as held past half way. */
const PAD_PRESS = 0.5;

export class Devices {
  readonly #down = new Set<string>();
  #pressed = new Set<string>();
  #padDown = new Set<string>();
  #padPressed = new Set<string>();
  #pad: PadState | undefined;
  #mouseX = 0;
  #mouseY = 0;
  #wheel = 0;
  #pointer: { x: number; y: number } | null = null;

  keyDown(code: string): void {
    if (this.#down.has(code)) return;
    this.#down.add(code);
    this.#pressed.add(code);
  }

  keyUp(code: string): void {
    this.#down.delete(code);
  }

  mouseMove(dx: number, dy: number): void {
    this.#mouseX += dx;
    this.#mouseY += dy;
  }

  /** The pointer's place over the canvas, in CSS pixels from its top left corner. */
  pointerAt(x: number, y: number): void {
    this.#pointer = { x, y };
  }

  wheel(deltaY: number): void {
    this.#wheel += deltaY;
  }

  /** The pads as polled this frame. Buttons that went down since the last poll count as pressed. */
  setPads(pads: readonly (PadState | null | undefined)[]): void {
    const pad = pads.find((p): p is PadState => p !== null && p !== undefined);
    const down = new Set<string>();
    if (pad !== undefined) {
      PAD_BUTTONS.forEach((name, i) => { if ((pad.buttons[i] ?? 0) > PAD_PRESS) down.add(name); });
    }
    for (const name of down) if (!this.#padDown.has(name)) this.#padPressed.add(name);
    this.#padDown = down;
    this.#pad = pad;
  }

  /** Releases everything, as when the page loses focus. */
  releaseAll(): void {
    this.#down.clear();
    this.#padDown = new Set();
    this.#mouseX = this.#mouseY = this.#wheel = 0;
  }

  /** Everything since the last call, then starts counting again. */
  frame(): DeviceFrame {
    const out: DeviceFrame = {
      down: new Set(this.#down),
      pressed: this.#pressed,
      padDown: this.#padDown,
      padPressed: this.#padPressed,
      mouseX: this.#mouseX,
      mouseY: this.#mouseY,
      wheel: this.#wheel,
      pad: this.#pad,
      pointer: this.#pointer,
    };
    this.#pressed = new Set();
    this.#padPressed = new Set();
    this.#mouseX = this.#mouseY = this.#wheel = 0;
    return out;
  }
}
