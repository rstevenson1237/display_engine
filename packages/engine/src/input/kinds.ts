// The input module's content kinds (docs/design/E4-input-and-cameras.md section 2.1): contexts, actions and axes with
// their default bindings, written in a game's input.kdl.

import { defineKind, t, type Plugin } from '../core/index.ts';
import { KEY_CONTROLS, PAD_ACTION_CONTROLS, PAD_AXIS_CONTROLS, PAD_STICK_CONTROLS } from './controls.ts';

/** A context: a set of actions that is on or off together. `blocks` silences every context below it. */
export const InputContextKind = defineKind('input-context', {
  active: t.bool(false),
  blocks: t.bool(false),
  pointerLock: t.bool(false),
});

/** A button: held, pressed or released. Any of its controls holds it. */
export const ActionKind = defineKind('action', {
  context: t.ref('input-context', 'play'),
  keys: t.list(t.oneOf(...KEY_CONTROLS)),
  pad: t.list(t.oneOf(...PAD_ACTION_CONTROLS)),
});

/** One axis: two keys (negative, positive), pad stick halves or triggers, and the mouse wheel or one mouse axis. */
export const AxisKind = defineKind('axis', {
  context: t.ref('input-context', 'play'),
  keys: t.list(t.oneOf(...KEY_CONTROLS)),
  pad: t.list(t.oneOf(...PAD_AXIS_CONTROLS)),
  mouse: t.oneOf('none', 'wheel', 'x', 'y'),
  scale: t.num(1),
  deadzone: t.num(0.15),
});

/** Two axes: four keys (up, down, left, right), pad sticks, and mouse movement. */
export const Axis2Kind = defineKind('axis2', {
  context: t.ref('input-context', 'play'),
  keys: t.list(t.oneOf(...KEY_CONTROLS)),
  pad: t.list(t.oneOf(...PAD_STICK_CONTROLS)),
  mouse: t.oneOf('none', 'move'),
  scale: t.num(1),
  deadzone: t.num(0.15),
});

export const INPUT_KINDS = [InputContextKind, ActionKind, AxisKind, Axis2Kind];

/** The input kinds alone, for `content.config.ts`. The browser plugin, `inputPlugin()`, brings the same kinds. */
export const inputContent: Plugin = { name: 'input', kinds: INPUT_KINDS };
