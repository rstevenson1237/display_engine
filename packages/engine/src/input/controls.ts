// Control names (docs/design/E4-input-and-cameras.md section 2.1). Keyboard keys are `KeyboardEvent.code` values, mouse
// buttons are `Mouse0` to `Mouse2`, and gamepad controls follow the browser's standard gamepad mapping.

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => `Key${c}`);
const digits = '0123456789'.split('').map((d) => `Digit${d}`);
const functionKeys = Array.from({ length: 12 }, (_, i) => `F${i + 1}`);
const numpad = [...'0123456789'.split('').map((d) => `Numpad${d}`),
  'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal', 'NumpadEnter'];
const named = [
  'Space', 'Enter', 'Escape', 'Tab', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight',
  'CapsLock', 'Backquote', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon', 'Quote',
  'Comma', 'Period', 'Slash',
];

/** Mouse buttons by `MouseEvent.button`. */
export const MOUSE_BUTTONS = ['Mouse0', 'Mouse1', 'Mouse2'] as const;

/** Everything an `action` or `axis` may name under `keys`. */
export const KEY_CONTROLS: [string, ...string[]] = ['Space', ...letters, ...digits, ...named.slice(1), ...functionKeys,
  ...numpad, ...MOUSE_BUTTONS];

/** Gamepad buttons, in the standard mapping's order: index i is `buttons[i]`. */
export const PAD_BUTTONS = [
  'A', 'B', 'X', 'Y', 'LeftBumper', 'RightBumper', 'LeftTrigger', 'RightTrigger', 'Select', 'Start',
  'LeftStickPress', 'RightStickPress', 'DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight', 'Home',
] as const;

/** Sticks as two-axis controls: the axes' indices in the standard mapping, x then y. `DPad` reads the four buttons. */
export const PAD_STICKS = { LeftStick: [0, 1], RightStick: [2, 3], DPad: [-1, -1] } as const;
export type PadStick = keyof typeof PAD_STICKS;

/** One-axis pad controls: stick halves and triggers. */
export const PAD_AXES = ['LeftStickX', 'LeftStickY', 'RightStickX', 'RightStickY', 'LeftTrigger', 'RightTrigger'] as const;

/** Everything an `action` may name under `pad`. */
export const PAD_ACTION_CONTROLS = [...PAD_BUTTONS] as [string, ...string[]];
/** Everything an `axis` may name under `pad`. */
export const PAD_AXIS_CONTROLS = [...PAD_AXES] as [string, ...string[]];
/** Everything an `axis2` may name under `pad`. */
export const PAD_STICK_CONTROLS = Object.keys(PAD_STICKS) as [string, ...string[]];
