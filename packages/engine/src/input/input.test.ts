// E4 tests in Node (docs/design/E4-input-and-cameras.md section 6, tests 1 to 3): the input kinds, the device state,
// the binding map with contexts, and rebinding.

import { describe, expect, it } from 'vitest';
import { compileContent, loadContent } from '../content/index.ts';
import { formatError } from '../content/errors.ts';
import { scenePlugin } from '../scene/index.ts';
import { deadzone, InputMap } from './bindings.ts';
import { Devices } from './devices.ts';
import { inputContent } from './kinds.ts';
import { inputRecords } from './plugin.ts';
import { memoryStore } from './store.ts';

const INPUT = `
input-context "play" active=#true pointer-lock=#true
input-context "menu" blocks=#true
input-context "overlay"

action "jump" context="play" {
    keys "Space" "KeyJ"
    pad "A"
}
action "fire" context="play" {
    keys "Mouse0"
}
action "back" context="menu" {
    keys "Escape"
}
axis "zoom" context="play" mouse="wheel" scale=0.01 {
    keys "Equal" "Minus"
    pad "RightTrigger"
}
axis2 "move" context="play" {
    keys "KeyW" "KeyS" "KeyA" "KeyD"
    pad "LeftStick"
}
axis2 "look" context="play" mouse="move" scale=2 {
    pad "RightStick"
}
third-person-camera "follow" look="look" zoom="zoom" distance=5
`;

function compile(text = INPUT) {
  return compileContent([{ name: 'game', files: [{ path: 'content/input.kdl', text }] }], [scenePlugin, inputContent]);
}

function setup() {
  const result = compile();
  expect(result.errors.map(formatError)).toEqual([]);
  const warnings: string[] = [];
  const map = new InputMap(inputRecords(loadContent(result.content!)), (m) => warnings.push(m));
  return { map, devices: new Devices(), warnings };
}

describe('input kinds (test 1)', () => {
  it('decode, and rig kinds may name the axes', () => {
    const content = loadContent(compile().content!);
    const r = inputRecords(content);
    expect(r.actions['jump']).toEqual({ context: 'play', keys: ['Space', 'KeyJ'], pad: ['A'] });
    expect(r.axes2['look']).toMatchObject({ mouse: 'move', scale: 2, pad: ['RightStick'] });
    expect(r.contexts['play']).toEqual({ active: true, blocks: false, pointerLock: true });
  });

  it('reject an unknown control with a suggestion', () => {
    const result = compile('action "jump" context="play" {\n    keys "Spcae"\n}\ninput-context "play"\n');
    const messages = result.errors.map(formatError).join('\n');
    expect(messages).toContain('Spcae');
    expect(messages).toContain('Space');
  });

  it('reject a rig naming an axis that does not exist', () => {
    const result = compile('third-person-camera "follow" look="nope"\n');
    expect(result.errors.map(formatError).join('\n')).toContain('nope');
  });
});

describe('devices and bindings (test 2)', () => {
  it('a key gives its action, and either of two keys holds it', () => {
    const { map, devices } = setup();
    devices.keyDown('Space');
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(true);
    expect(map.justPressed('jump')).toBe(true);
    expect(map.fired).toEqual(['jump']);
    devices.keyDown('KeyJ');
    devices.keyUp('Space');
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(true);
    expect(map.justPressed('jump')).toBe(false);
    devices.keyUp('KeyJ');
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(false);
    expect(map.justReleased('jump')).toBe(true);
  });

  it('a toggled action latches on one press and lets go on the next (E8)', () => {
    const { map, devices } = setup();
    map.setToggle('jump', true);
    devices.keyDown('Space');
    map.update(devices.frame());
    expect([map.pressed('jump'), map.justPressed('jump')]).toEqual([true, true]);
    devices.keyUp('Space');
    map.update(devices.frame());
    expect([map.pressed('jump'), map.justPressed('jump'), map.justReleased('jump')]).toEqual([true, false, false]);
    devices.keyDown('Space');
    map.update(devices.frame());
    expect([map.pressed('jump'), map.justReleased('jump')]).toEqual([false, true]);
    devices.keyUp('Space');
    devices.keyDown('Space');
    map.update(devices.frame());
    map.setToggle('jump', false);
    devices.keyUp('Space');
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(false);
    expect(map.toggles).toEqual([]);
    expect(() => map.setToggle('nope', true)).toThrow('nope');
  });

  it('the pointer is unknown until it moves, then stays where it was last put (E6)', () => {
    const { devices } = setup();
    expect(devices.frame().pointer).toBeNull();
    devices.pointerAt(120, 80);
    devices.pointerAt(130, 90);
    expect(devices.frame().pointer).toEqual({ x: 130, y: 90 });
    expect(devices.frame().pointer).toEqual({ x: 130, y: 90 });
  });

  it('a press and release inside one frame still counts as pressed', () => {
    const { map, devices } = setup();
    devices.keyDown('Mouse0');
    devices.keyUp('Mouse0');
    map.update(devices.frame());
    expect(map.pressed('fire')).toBe(false);
    expect(map.justPressed('fire')).toBe(true);
    expect(map.justReleased('fire')).toBe(true);
    map.update(devices.frame());
    expect(map.justPressed('fire')).toBe(false);
  });

  it('axis2 from keys is y up, and diagonals have length 1', () => {
    const { map, devices } = setup();
    devices.keyDown('KeyW');
    map.update(devices.frame());
    expect(map.axis2('move')).toMatchObject({ x: 0, y: 1 });
    devices.keyDown('KeyD');
    map.update(devices.frame());
    const { x, y } = map.axis2('move');
    expect(Math.hypot(x, y)).toBeCloseTo(1);
    expect(x).toBeCloseTo(Math.SQRT1_2);
  });

  it('sticks pass a rescaled deadzone, y up', () => {
    expect(deadzone(0.1, 0.15)).toBe(0);
    expect(deadzone(1, 0.15)).toBe(1);
    expect(deadzone(-0.575, 0.15)).toBeCloseTo(-0.5);
    const { map, devices } = setup();
    devices.setPads([null, { buttons: [1], axes: [0, -1, 0.1, 0] }]);
    map.update(devices.frame());
    expect(map.axis2('move').y).toBeCloseTo(1);
    expect(map.axis2('look')).toMatchObject({ x: 0, y: 0 });
    expect(map.justPressed('jump')).toBe(true);
    devices.setPads([{ buttons: [1], axes: [0, 0, 0, 0] }]);
    map.update(devices.frame());
    expect(map.justPressed('jump')).toBe(false);
    expect(map.pressed('jump')).toBe(true);
  });

  it('mouse movement is scaled, y up, and resets each frame; the wheel feeds its axis', () => {
    const { map, devices } = setup();
    devices.mouseMove(3, 4);
    devices.mouseMove(1, 0);
    devices.wheel(100);
    map.update(devices.frame());
    expect(map.axis2('look')).toMatchObject({ dx: 8, dy: -8 });
    expect(map.axis('zoom').delta).toBeCloseTo(1);
    map.update(devices.frame());
    expect(map.axis2('look')).toMatchObject({ dx: 0, dy: 0 });
    devices.keyDown('Minus');
    map.update(devices.frame());
    expect(map.axis('zoom').value).toBe(1);
  });

  it('a blocking context silences the ones below, and popping it restores them', () => {
    const { map, devices } = setup();
    expect(map.contexts).toEqual(['play']);
    expect(map.wantsPointerLock).toBe(true);
    map.push('menu');
    expect(map.wantsPointerLock).toBe(false);
    devices.keyDown('Space');
    devices.keyDown('Escape');
    devices.keyDown('KeyW');
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(false);
    expect(map.axis2('move').y).toBe(0);
    expect(map.pressed('back')).toBe(true);
    map.pop('menu');
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(true);
    expect(map.justPressed('jump')).toBe(false);
    expect(map.axis2('move').y).toBe(1);
    map.push('overlay');
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(true);
    expect(() => map.push('nope')).toThrow(/no input-context "nope"/);
  });

  it('losing focus releases everything', () => {
    const { map, devices } = setup();
    devices.keyDown('Space');
    devices.keyDown('KeyW');
    map.update(devices.frame());
    devices.releaseAll();
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(false);
    expect(map.axis2('move').y).toBe(0);
  });
});

describe('rebinding (test 3)', () => {
  it('changes what fires, saves only the difference, reads back and resets', () => {
    const { map, devices, warnings } = setup();
    map.rebind('jump', 'keys', 0, 'KeyK');
    expect(map.bindings('jump')).toEqual({ keys: ['KeyK', 'KeyJ'], pad: ['A'] });
    devices.keyDown('Space');
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(false);
    devices.keyDown('KeyK');
    map.update(devices.frame());
    expect(map.pressed('jump')).toBe(true);
    map.rebind('move', 'keys', 0, 'ArrowUp');
    expect(map.overrides()).toEqual({ jump: { keys: ['KeyK', 'KeyJ'] }, move: { keys: ['ArrowUp', 'KeyS', 'KeyA', 'KeyD'] } });
    expect(() => map.rebind('jump', 'pad', 0, 'LeftStick')).toThrow(/not a control/);

    const store = memoryStore();
    store.save(map.overrides());
    const again = setup();
    again.map.loadOverrides(store.load()!);
    expect(again.map.bindings('jump').keys).toEqual(['KeyK', 'KeyJ']);

    map.rebind('jump', 'keys', 0, 'Space');
    expect(map.overrides()).toEqual({ move: { keys: ['ArrowUp', 'KeyS', 'KeyA', 'KeyD'] } });
    map.reset();
    expect(map.overrides()).toEqual({});
    store.save(map.overrides());
    expect(store.data.size).toBe(0);
    expect(warnings).toEqual([]);
  });

  it('drops a saved binding the content no longer has, with one warning', () => {
    const { map, warnings } = setup();
    map.loadOverrides({ gone: { keys: ['KeyG'] }, jump: { pad: ['B'] } });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"gone"');
    expect(map.bindings('jump').pad).toEqual(['B']);
  });

  it('treats unreadable saved data as none', () => {
    const store = memoryStore();
    store.data.set('memory', '{not json');
    expect(store.load()).toBeUndefined();
  });
});
