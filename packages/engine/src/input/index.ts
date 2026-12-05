// display-engine/input: keyboard, mouse with pointer lock and gamepad, read as named actions and axes from input.kdl,
// with contexts and saved rebinding (docs/design/E4-input-and-cameras.md section 2).

export {
  KEY_CONTROLS, MOUSE_BUTTONS, PAD_BUTTONS, PAD_STICKS, PAD_AXES, type PadStick,
} from './controls.ts';
export { InputContextKind, ActionKind, AxisKind, Axis2Kind, INPUT_KINDS, inputContent } from './kinds.ts';
export { Devices, type DeviceFrame, type PadState } from './devices.ts';
export {
  InputMap, deadzone, type InputRecords, type Binding, type Overrides, type AxisValue, type Axis2Value,
  type ContextRecord, type ActionRecord, type AxisRecord, type Axis2Record,
} from './bindings.ts';
export { storageStore, memoryStore, storageKey, type BindingStore, type KeyValueStorage } from './store.ts';
export { attachBrowserInput, pollPads, type BrowserInputOptions } from './browser.ts';
export { inputPlugin, inputRecords, type InputPlugin, type InputOptions } from './plugin.ts';
