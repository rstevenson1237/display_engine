// E4 tests in Node (docs/design/E4-input-and-cameras.md section 6, tests 4 to 6): rig maths, blending and shake, and
// the director over compiled content.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Quaternion, Vector2, Vector3 } from 'three';
import { createData, type Kind } from '../../core/index.ts';
import { compileContent, loadContent } from '../../content/index.ts';
import { formatError } from '../../content/errors.ts';
import { RIG_KINDS, scenePlugin, CameraSettingsKind, type RigKind } from '../../scene/index.ts';
import { CameraDirector } from './director.ts';
import {
  blendPose, forwardOf, noInput, pose, startRig, stepRig, type CameraPose, type RigInput, type RigSettings,
  type TargetPose,
} from './rigs.ts';
import { Shake } from './shake.ts';

const settingsOf = <K extends RigKind>(kind: K, over: Partial<RigSettings<K>> = {}): RigSettings<K> =>
  ({ ...createData((RIG_KINDS[kind] as Kind).schema), ...over }) as unknown as RigSettings<K>;

const forward = (p: CameraPose): Vector3 => new Vector3(0, 0, -1).applyQuaternion(p.rotation);
const target = (x = 0, y = 0, z = 0, rotation = new Quaternion()): TargetPose => ({ position: new Vector3(x, y, z), rotation });

function run(kind: RigKind, settings: RigSettings, input: RigInput = noInput(), t?: TargetPose, dt = 1 / 30,
  probe?: (a: Vector3, b: Vector3) => number) {
  const state = startRig(kind, settings, t);
  const out = pose();
  stepRig(kind, state, settings, input, t, dt, out, probe);
  return { state, out };
}

const deg = (d: number): number => (d * Math.PI) / 180;

describe('rigs (test 4)', () => {
  it('every rig looks along -z at yaw 0', () => {
    // A target facing -z (turned 180 degrees) puts the following rigs at yaw 0 too.
    const facingAway = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
    for (const kind of Object.keys(RIG_KINDS) as RigKind[]) {
      const s = settingsOf(kind, { yaw: 0 } as never);
      const { out } = run(kind, s, noInput(), target(0, 0, 0, facingAway));
      const f = forward(out);
      if (kind === 'top-down') {
        expect(f.y).toBeCloseTo(-1);
        expect(new Vector3(0, 1, 0).applyQuaternion(out.rotation).z).toBeCloseTo(-1);
      } else {
        expect(f.x, kind).toBeCloseTo(0);
        expect(f.z, kind).toBeLessThan(0);
      }
    }
    expect(forwardOf(0).z).toBe(-1);
  });

  it('first-person sits at eye height, turns with look and clamps pitch', () => {
    const s = settingsOf('first-person');
    const input = noInput();
    input.look.dy = 10000;
    const { out, state } = run('first-person', s, input, target(1, 0, 2));
    expect(out.position.toArray()).toEqual([1, 1.6, 2]);
    expect(state.pitch).toBeCloseTo(deg(85));
    const right = noInput();
    right.look.dx = 100;
    const turned = run('first-person', s, right, target());
    // Mouse right turns right: yaw goes down from the target's heading (pi for a target facing +z).
    expect(turned.state.yaw).toBeCloseTo(Math.PI - 100 * s.lookSpeed);
  });

  it('third-person sits behind and above, the probe shortens the arm, and zoom clamps', () => {
    const s = settingsOf('third-person', { distance: 4, height: 1.5, pitch: 0, shoulder: 0 });
    const { out } = run('third-person', s, noInput(), target());
    // The target faces +z, so the camera is behind it at -z and looks along +z.
    expect(out.position.x).toBeCloseTo(0);
    expect(out.position.y).toBeCloseTo(1.5);
    expect(out.position.z).toBeCloseTo(-4);
    expect(forward(out).z).toBeCloseTo(1);
    const probed = run('third-person', s, noInput(), target(), 1 / 30, () => 2);
    expect(probed.out.position.z).toBeCloseTo(-2);
    const zoomIn = noInput();
    zoomIn.zoom.delta = -100;
    expect(run('third-person', s, zoomIn, target()).state.distance).toBe(s.minDistance);
  });

  it('the probe shortens the arm at once and lets it back out over probe-return, with its radius', () => {
    const s = settingsOf('third-person', { distance: 4, height: 1.5, pitch: 0, shoulder: 0, probeRadius: 0.3, probeReturn: 0.3 });
    const state = startRig('third-person', s, target());
    const out = pose();
    let clear = 1.5;
    const radii: (number | undefined)[] = [];
    const probe = (_a: Vector3, _b: Vector3, r?: number): number => { radii.push(r); return clear; };
    stepRig('third-person', state, s, noInput(), target(), 1 / 30, out, probe);
    expect(state.arm).toBeCloseTo(1.5);
    expect(out.position.z).toBeCloseTo(-1.5);
    expect(radii[0]).toBe(0.3);
    clear = 10;
    stepRig('third-person', state, s, noInput(), target(), 1 / 30, out, probe);
    expect(state.arm).toBeGreaterThan(1.5);
    expect(state.arm).toBeLessThan(4);
    for (let i = 0; i < 30; i++) stepRig('third-person', state, s, noInput(), target(), 1 / 30, out, probe);
    expect(state.arm).toBeCloseTo(4, 1);
    expect(out.position.z).toBeCloseTo(-4, 1);
  });

  it('third-person lag closes the gap over time, not at once', () => {
    const s = settingsOf('third-person', { lag: 0.5 });
    const state = startRig('third-person', s, target());
    const out = pose();
    stepRig('third-person', state, s, noInput(), target(10, 0, 0), 1 / 30, out);
    expect(state.focus.x).toBeGreaterThan(0);
    expect(state.focus.x).toBeLessThan(10);
    for (let i = 0; i < 60; i++) stepRig('third-person', state, s, noInput(), target(10, 0, 0), 1 / 30, out);
    expect(state.focus.x).toBeCloseTo(10, 2);
  });

  it('third-person lock eases the yaw to look at the point and ignores sideways look (E13)', () => {
    const s = settingsOf('third-person', { lockEase: 0.12, distance: 4, pitch: 0, shoulder: 0 });
    const state = startRig('third-person', s, target());
    const out = pose();
    const input = noInput();
    // A target to the east: the camera should come to look along +x, which is yaw -90 degrees.
    input.lock = new Vector3(6, 1, 0);
    input.look = { x: 1, y: 0, dx: 50, dy: 0 };
    // It starts behind the target, looking along -z (yaw pi), and turns the short way.
    const wrapped = (): number => Math.atan2(Math.sin(state.yaw), Math.cos(state.yaw));
    stepRig('third-person', state, s, input, target(), 1 / 30, out);
    expect(wrapped()).toBeLessThan(-Math.PI / 2);
    for (let i = 0; i < 60; i++) stepRig('third-person', state, s, input, target(), 1 / 30, out);
    expect(wrapped()).toBeCloseTo(-Math.PI / 2, 3);
    expect(forward(out).x).toBeGreaterThan(0.99);
    // Released, look input turns it again.
    input.lock = null;
    stepRig('third-person', state, s, input, target(), 1 / 30, out);
    expect(wrapped()).toBeLessThan(-Math.PI / 2 - 0.1);
  });

  it('strategy pans in the camera frame and stays inside its bounds', () => {
    const s = settingsOf('strategy', { yaw: 0, distance: 10, panSpeed: 1 });
    const input = noInput();
    input.move.y = 1;
    const { state } = run('strategy', s, input, undefined, 0.5);
    expect(state.focus.z).toBeCloseTo(-5);
    const bounded = settingsOf('strategy', { yaw: 0, distance: 10, boundsMin: new Vector2(-2, -2), boundsMax: new Vector2(2, 2) });
    expect(run('strategy', bounded, input, undefined, 0.5).state.focus.z).toBeCloseTo(-2);
    const turned = settingsOf('strategy', { yaw: Math.PI / 2, distance: 10 });
    const side = run('strategy', turned, input, undefined, 0.5);
    expect(side.state.focus.x).toBeCloseTo(-5);
    expect(side.out.position.y).toBeCloseTo(10 * Math.sin(s.pitch));
  });

  it('top-down looks straight down from its height and follows its target', () => {
    const s = settingsOf('top-down', { height: 12 });
    const { out } = run('top-down', s, noInput(), target(3, 0, 4));
    expect(out.position.toArray()).toEqual([3, 12, 4]);
    expect(forward(out).y).toBeCloseTo(-1);
  });

  it('isometric keeps its angles, and an orthographic rig zooms its view height', () => {
    const s = settingsOf('isometric', { viewHeight: 10 });
    const input = noInput();
    input.zoom.delta = 2;
    const { out } = run('isometric', s, input, target());
    const f = forward(out);
    expect(Math.asin(-f.y)).toBeCloseTo(deg(35.264));
    expect(Math.atan2(-f.x, -f.z)).toBeCloseTo(deg(45));
    expect(out.viewHeight).toBe(12);
  });

  it('free flies along its look', () => {
    const s = settingsOf('free', { speed: 2, start: new Vector3(0, 1, 0) });
    const input = noInput();
    input.move.y = 1;
    const { out } = run('free', s, input, undefined, 1);
    expect(out.position.toArray().map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 1, -2]);
  });
});

describe('blending (test 5)', () => {
  const a = (): CameraPose => ({ ...pose(), fov: 60 });
  const b = (): CameraPose => {
    const p = pose();
    p.position.set(10, 0, 0);
    p.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 1);
    p.fov = 80;
    p.viewHeight = 8;
    return p;
  };

  it('starts and ends at the two poses, passes between them, and switches projection half way', () => {
    const out = pose();
    blendPose(a(), b(), 0, out);
    expect(out.position.x).toBe(0);
    expect(out.viewHeight).toBe(0);
    blendPose(a(), b(), 1, out);
    expect(out.position.x).toBe(10);
    expect(out.fov).toBe(80);
    expect(out.viewHeight).toBe(8);
    blendPose(a(), b(), 0.5, out);
    expect(out.position.x).toBeCloseTo(5);
    expect(out.fov).toBeCloseTo(70);
    expect(out.viewHeight).toBe(8);
    blendPose(a(), b(), 0.49, out);
    expect(out.viewHeight).toBe(0);
    blendPose(a(), b(), 0.25, out);
    expect(out.position.x).toBeGreaterThan(0);
    expect(out.position.x).toBeLessThan(2.5);
  });
});

describe('shake (test 6)', () => {
  const settings = { shakeAngle: deg(4), shakeOffset: 0.1, shakeFrequency: 12, shakeDecay: 1.5 };

  it('changes nothing at zero trauma, decays to zero, and repeats exactly', () => {
    const still = pose();
    new Shake().apply(still, settings);
    expect(still.position.toArray()).toEqual([0, 0, 0]);
    expect(still.rotation.toArray()).toEqual([0, 0, 0, 1]);

    const runOnce = (): number[] => {
      const shake = new Shake();
      shake.add(0.8);
      const out: number[] = [];
      for (let i = 0; i < 10; i++) {
        shake.step(1 / 30, settings);
        const p = pose();
        shake.apply(p, settings);
        out.push(p.position.x, p.rotation.y);
      }
      return out;
    };
    const first = runOnce();
    expect(first.some((v) => v !== 0)).toBe(true);
    expect(runOnce()).toEqual(first);

    const shake = new Shake();
    shake.add(0.5);
    for (let i = 0; i < 30; i++) shake.step(1 / 30, settings);
    expect(shake.trauma).toBe(0);
    const scaled = new Shake();
    scaled.add(1);
    scaled.step(0.1, settings);
    const off = pose();
    scaled.apply(off, settings, 0);
    expect(off.position.toArray()).toEqual([0, 0, 0]);
  });
});

describe('the director', () => {
  const content = (() => {
    const result = compileContent([
      { name: 'engine', files: [{ path: 'engine/camera.kdl', text: readFileSync(new URL('../../../content/camera.kdl', import.meta.url), 'utf8') }] },
      { name: 'game', files: [{ path: 'content/cameras.kdl', text: 'third-person-camera "follow" distance=4\nisometric-camera "iso" view-height=10\n' }] },
    ], [scenePlugin]);
    expect(result.errors.map(formatError)).toEqual([]);
    return loadContent(result.content!);
  })();

  it('is manual until a rig is used, blends over the set time, and keeps each rig state', () => {
    const d = new CameraDirector(content);
    const at = () => target();
    expect(d.update(1 / 30, undefined, at)).toBeUndefined();
    d.use('follow', { target: 5 });
    const first = d.update(1 / 30, undefined, at)!;
    expect(first.position.z).toBeCloseTo(-4 * Math.cos(deg(15)));
    expect(d.blending).toBe(false);
    d.use('iso', { blend: 0.2 });
    expect(d.kind).toBe('isometric');
    const mid = d.update(0.1, undefined, at)!;
    expect(d.blending).toBe(true);
    expect(mid.viewHeight).toBe(10);
    d.update(0.1, undefined, at);
    expect(d.blending).toBe(false);
    expect(content.get(CameraSettingsKind, 'default').blend).toBe(0.5);
    expect(() => d.use('nope')).toThrow(/no camera rig "nope"/);
    d.shake('heavy');
    expect(d.trauma).toBeCloseTo(0.6);
    d.use(null);
    expect(d.active).toBeNull();
  });
});
