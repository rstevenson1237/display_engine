// Camera rigs (docs/design/E4-input-and-cameras.md section 3.2). Each rig is a pure step from its state, its settings
// from KDL, the frame's input and the followed entity's pose to a camera pose. No clock and no browser object: the
// frame time is passed in, so a fixed number of manual steps gives a fixed picture, and Node tests run the maths.
//
// Conventions: at yaw 0 a camera looks along -z, as three.js cameras do. Yaw turns counter-clockwise seen from above.
// A first-person or free rig's pitch is positive looking up; the other rigs keep an elevation, positive above the
// point they look at.

import { Euler, Quaternion, Vector3, type Vector2 } from 'three';
import { type DataOf } from '../../core/index.ts';
import { RIG_KINDS, type RigKind } from '../../scene/index.ts';

export type { RigKind };
export type RigSettings<K extends RigKind = RigKind> = Readonly<DataOf<(typeof RIG_KINDS)[K]['schema']>>;

export interface CameraPose {
  position: Vector3;
  rotation: Quaternion;
  fov: number;
  near: number;
  /** Above 0, an orthographic camera this many metres tall. */
  viewHeight: number;
}

/** Where a rig's target is this frame, blended between ticks. */
export interface TargetPose {
  readonly position: Vector3;
  readonly rotation: Quaternion;
}

/** The frame's input, as the input module's axes give it. Missing parts read as zero. */
export interface RigInput {
  look: { x: number; y: number; dx: number; dy: number };
  move: { x: number; y: number };
  zoom: { value: number; delta: number };
  turn: { value: number; delta: number };
  /** A point the third-person rig keeps in view: a locked target (E13). Null when nothing is locked. */
  lock: Vector3 | null;
}

/**
 * Returns how far a ball of `radius` may go from `from` toward `to` before something is in the way. The physics
 * plugin supplies one (E5 design note 5).
 */
export type Probe = (from: Vector3, to: Vector3, radius?: number) => number;

export interface RigState {
  yaw: number;
  /** Pitch for first-person and free rigs; elevation for the others. */
  pitch: number;
  /** Arm length, distance or height, by rig. */
  distance: number;
  viewHeight: number;
  /** The point the rig looks at or pivots on. */
  focus: Vector3;
  /** The camera's own position, for rigs that keep one. */
  position: Vector3;
  /** The third-person arm length the probe leaves clear: it shortens at once and eases back out. */
  arm: number;
}

export const pose = (): CameraPose => ({
  position: new Vector3(), rotation: new Quaternion(), fov: 70, near: 0.05, viewHeight: 0,
});

export function copyPose(to: CameraPose, from: CameraPose): CameraPose {
  to.position.copy(from.position);
  to.rotation.copy(from.rotation);
  to.fov = from.fov;
  to.near = from.near;
  to.viewHeight = from.viewHeight;
  return to;
}

export const noInput = (): RigInput => ({
  look: { x: 0, y: 0, dx: 0, dy: 0 }, move: { x: 0, y: 0 }, zoom: { value: 0, delta: 0 }, turn: { value: 0, delta: 0 }, lock: null,
});

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const euler = new Euler(0, 0, 0, 'YXZ');
const scratch = new Vector3();
const scratch2 = new Vector3();

/** The heading a target faces, as a camera yaw that looks the same way. Models face +z. */
export function headingOf(rotation: Quaternion): number {
  scratch.set(0, 0, 1).applyQuaternion(rotation);
  return Math.atan2(scratch.x, scratch.z) + Math.PI;
}

/** The ground direction a camera at `yaw` looks along, and the one to its right. */
export function forwardOf(yaw: number, out = new Vector3()): Vector3 {
  return out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
}
export function rightOf(yaw: number, out = new Vector3()): Vector3 {
  return out.set(Math.cos(yaw), 0, -Math.sin(yaw));
}

/** The rig's starting state. Rigs that follow a target start behind it, facing its way. */
export function startRig(kind: RigKind, settings: RigSettings, target?: TargetPose): RigState {
  const s = settings as RigSettings & Record<string, unknown>;
  const state: RigState = {
    yaw: settings.yaw,
    pitch: typeof s['pitch'] === 'number' ? s['pitch'] : 0,
    distance: typeof s['distance'] === 'number' ? s['distance'] : typeof s['height'] === 'number' ? s['height'] : 0,
    viewHeight: settings.viewHeight,
    focus: target ? target.position.clone() : new Vector3(),
    position: kind === 'free' ? (settings as RigSettings<'free'>).start.clone() : new Vector3(),
    arm: 0,
  };
  state.arm = state.distance;
  if ((kind === 'first-person' || kind === 'third-person') && target) state.yaw = headingOf(target.rotation) + settings.yaw;
  if (kind === 'first-person') state.pitch = 0;
  return state;
}

/** Changes the zoomed value: an orthographic rig's view height, otherwise its distance. */
function zoom(state: RigState, settings: RigSettings, input: RigInput, dt: number, lo: number, hi: number): void {
  const amount = settings.zoomStep * (input.zoom.delta + input.zoom.value * dt);
  if (amount === 0) return;
  if (state.viewHeight > 0) state.viewHeight = Math.max(0.5, state.viewHeight + amount);
  else state.distance = clamp(state.distance + amount, lo, hi);
}

/** Turns from look input: mouse delta is added as is, rates scale by the turn rate and the frame time. */
function look(state: RigState, settings: RigSettings, input: RigInput, dt: number, pitchSign: number): void {
  state.yaw -= input.look.dx * settings.lookSpeed + input.look.x * settings.turnRate * dt;
  state.pitch += pitchSign * (input.look.dy * settings.lookSpeed + input.look.y * settings.turnRate * dt);
}

function turn(state: RigState, settings: RigSettings, input: RigInput, dt: number): void {
  state.yaw -= input.turn.delta * settings.lookSpeed + input.turn.value * settings.turnRate * dt;
}

/** Moves a ground point by the move input, in the camera's frame. */
function pan(state: RigState, input: RigInput, speed: number, dt: number): void {
  if (input.move.x === 0 && input.move.y === 0) return;
  state.focus.addScaledVector(rightOf(state.yaw, scratch), input.move.x * speed * dt);
  state.focus.addScaledVector(forwardOf(state.yaw, scratch), input.move.y * speed * dt);
}

/** Places the camera `distance` from `focus` at `yaw` and elevation `pitch`, looking at it. */
function orbit(out: CameraPose, focus: Vector3, yaw: number, elevation: number, distance: number): void {
  const c = Math.cos(elevation);
  out.position.set(Math.sin(yaw) * c, Math.sin(elevation), Math.cos(yaw) * c).multiplyScalar(distance).add(focus);
  out.rotation.setFromEuler(euler.set(-elevation, yaw, 0, 'YXZ'));
}

/** Runs one frame of a rig and writes the camera pose to `out`. */
export function stepRig(kind: RigKind, state: RigState, settings: RigSettings, input: RigInput,
  target: TargetPose | undefined, dt: number, out: CameraPose, probe?: Probe): void {
  out.fov = settings.fov;
  out.near = settings.near;
  switch (kind) {
    case 'first-person': {
      const s = settings as RigSettings<'first-person'>;
      look(state, s, input, dt, 1);
      state.pitch = clamp(state.pitch, s.pitchMin, s.pitchMax);
      if (target) state.position.copy(target.position).setY(target.position.y + s.eyeHeight);
      out.position.copy(state.position);
      out.rotation.setFromEuler(euler.set(state.pitch, state.yaw, 0, 'YXZ'));
      break;
    }
    case 'third-person': {
      const s = settings as RigSettings<'third-person'>;
      if (input.lock !== null) {
        // Locked: sideways look is ignored and the yaw eases toward looking from the pivot at the point.
        look(state, s, { ...input, look: { ...input.look, x: 0, dx: 0 } }, dt, -1);
        const dx = input.lock.x - state.focus.x, dz = input.lock.z - state.focus.z;
        if (dx * dx + dz * dz > 1e-6) {
          const want = Math.atan2(-dx, -dz);
          const gap = Math.atan2(Math.sin(want - state.yaw), Math.cos(want - state.yaw));
          state.yaw += s.lockEase > 0 ? gap * (1 - Math.exp((-3 * dt) / s.lockEase)) : gap;
        }
      } else {
        look(state, s, input, dt, -1);
      }
      state.pitch = clamp(state.pitch, s.pitchMin, s.pitchMax);
      zoom(state, s, input, dt, s.minDistance, s.maxDistance);
      if (target) {
        const k = s.lag > 0 ? 1 - Math.exp((-3 * dt) / s.lag) : 1;
        state.focus.lerp(target.position, k);
      }
      const pivot = scratch2.copy(state.focus).setY(state.focus.y + s.height)
        .addScaledVector(rightOf(state.yaw, scratch), s.shoulder);
      orbit(out, pivot, state.yaw, state.pitch, state.distance);
      if (probe) {
        const clear = Math.min(state.distance, Math.max(0, probe(pivot, out.position, s.probeRadius)));
        if (clear < state.arm || s.probeReturn <= 0) state.arm = clear;
        else state.arm += (clear - state.arm) * (1 - Math.exp((-3 * dt) / s.probeReturn));
        if (state.arm < state.distance) orbit(out, pivot, state.yaw, state.pitch, state.arm);
      } else {
        state.arm = state.distance;
      }
      break;
    }
    case 'strategy': {
      const s = settings as RigSettings<'strategy'>;
      turn(state, s, input, dt);
      zoom(state, s, input, dt, s.minDistance, s.maxDistance);
      pan(state, input, s.panSpeed * state.distance, dt);
      if (s.boundsMax.x > s.boundsMin.x || s.boundsMax.y > s.boundsMin.y) clampGround(state.focus, s.boundsMin, s.boundsMax);
      orbit(out, state.focus, state.yaw, s.pitch, state.distance);
      break;
    }
    case 'top-down': {
      const s = settings as RigSettings<'top-down'>;
      turn(state, s, input, dt);
      zoom(state, s, input, dt, 1, Number.POSITIVE_INFINITY);
      if (target) state.focus.copy(target.position);
      else pan(state, input, s.panSpeed * Math.max(state.distance, state.viewHeight), dt);
      out.position.copy(state.focus).setY(state.focus.y + state.distance);
      out.rotation.setFromEuler(euler.set(-Math.PI / 2, state.yaw, 0, 'YXZ'));
      break;
    }
    case 'isometric': {
      const s = settings as RigSettings<'isometric'>;
      turn(state, s, input, dt);
      zoom(state, s, input, dt, 1, Number.POSITIVE_INFINITY);
      if (target) state.focus.copy(target.position);
      else pan(state, input, s.panSpeed * Math.max(state.distance, state.viewHeight), dt);
      orbit(out, state.focus, state.yaw, s.pitch, state.distance);
      break;
    }
    case 'free': {
      const s = settings as RigSettings<'free'>;
      look(state, s, input, dt, 1);
      state.pitch = clamp(state.pitch, s.pitchMin, s.pitchMax);
      out.rotation.setFromEuler(euler.set(state.pitch, state.yaw, 0, 'YXZ'));
      const along = scratch.set(0, 0, -1).applyQuaternion(out.rotation);
      state.position.addScaledVector(along, input.move.y * s.speed * dt);
      state.position.addScaledVector(rightOf(state.yaw, scratch2), input.move.x * s.speed * dt);
      out.position.copy(state.position);
      break;
    }
  }
  out.viewHeight = state.viewHeight;
}

function clampGround(p: Vector3, min: Vector2, max: Vector2): void {
  p.x = clamp(p.x, min.x, max.x);
  p.z = clamp(p.z, min.y, max.y);
}

/** Eases from one pose to another. `t` runs from 0 to 1; a change of projection happens half way. */
export function blendPose(from: CameraPose, to: CameraPose, t: number, out: CameraPose): CameraPose {
  const k = clamp(t, 0, 1);
  const s = k * k * (3 - 2 * k);
  out.position.lerpVectors(from.position, to.position, s);
  out.rotation.slerpQuaternions(from.rotation, to.rotation, s);
  out.fov = from.fov + (to.fov - from.fov) * s;
  out.near = from.near + (to.near - from.near) * s;
  if (from.viewHeight > 0 && to.viewHeight > 0) out.viewHeight = from.viewHeight + (to.viewHeight - from.viewHeight) * s;
  else out.viewHeight = s < 0.5 ? from.viewHeight : to.viewHeight;
  return out;
}
