// Camera rig kinds (docs/design/E4-input-and-cameras.md section 3.1). The maths that reads them is in render/rigs/.
// Angles are degrees in KDL and radians in memory. Input names refer to the input module's axes.

import { defineKind, t, type Schema } from '../core/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

/** Fields every rig has. */
const shared = {
  fov: t.num(70),
  near: t.num(0.05),
  /** Above 0, the rig is orthographic and this many metres tall. */
  viewHeight: t.num(0),
  yaw: t.angle(0),
  look: t.ref('axis2'),
  move: t.ref('axis2'),
  zoom: t.ref('axis'),
  turn: t.ref('axis'),
  /** Radians of turn per unit of mouse delta (degrees a pixel in KDL). */
  lookSpeed: t.angle(deg(0.2)),
  /** Radians a second at full stick or key. */
  turnRate: t.angle(deg(120)),
  zoomStep: t.num(1),
} satisfies Schema;

export const FirstPersonCameraKind = defineKind('first-person-camera', {
  ...shared,
  eyeHeight: t.num(1.6),
  pitchMin: t.angle(deg(-85)),
  pitchMax: t.angle(deg(85)),
});

export const ThirdPersonCameraKind = defineKind('third-person-camera', {
  ...shared,
  height: t.num(1.5),
  distance: t.num(4),
  minDistance: t.num(1.5),
  maxDistance: t.num(8),
  shoulder: t.num(0),
  pitch: t.angle(deg(15)),
  pitchMin: t.angle(deg(-30)),
  pitchMax: t.angle(deg(70)),
  /** Seconds for the pivot to close most of the gap to the target; 0 follows exactly. */
  lag: t.num(0),
  /** The radius of the ball that camera collision casts, in metres. */
  probeRadius: t.num(0.2),
  /** Seconds for the arm to ease most of the way back out once nothing is in the way; 0 jumps back. */
  probeReturn: t.num(0.3),
  /** Seconds for the yaw to close most of the gap to a locked target (E13); 0 turns at once. */
  lockEase: t.num(0.12),
});

export const StrategyCameraKind = defineKind('strategy-camera', {
  ...shared,
  fov: t.num(50),
  distance: t.num(20),
  minDistance: t.num(8),
  maxDistance: t.num(50),
  pitch: t.angle(deg(55)),
  /** Metres a second at full input, per metre of distance. */
  panSpeed: t.num(1),
  boundsMin: t.vec2(0, 0),
  boundsMax: t.vec2(0, 0),
});

export const TopDownCameraKind = defineKind('top-down-camera', {
  ...shared,
  height: t.num(15),
  panSpeed: t.num(1),
});

export const IsometricCameraKind = defineKind('isometric-camera', {
  ...shared,
  yaw: t.angle(deg(45)),
  pitch: t.angle(deg(35.264)),
  distance: t.num(30),
  panSpeed: t.num(1),
});

export const FreeCameraKind = defineKind('free-camera', {
  ...shared,
  speed: t.num(6),
  start: t.vec3(0, 2, 5),
  pitch: t.angle(0),
  pitchMin: t.angle(deg(-89)),
  pitchMax: t.angle(deg(89)),
});

/** The director's settings: the default blend time and the shake. The engine layer has `default`. */
export const CameraSettingsKind = defineKind('camera-settings', {
  blend: t.num(0.5),
  shakeAngle: t.angle(deg(4)),
  shakeOffset: t.num(0.08),
  shakeFrequency: t.num(12),
  shakeDecay: t.num(1.5),
});

/** A named shake that game code starts by id. */
export const CameraShakeKind = defineKind('camera-shake', {
  trauma: t.num(0.4),
});

/** Each rig kind by the name the director uses. */
export const RIG_KINDS = {
  'first-person': FirstPersonCameraKind,
  'third-person': ThirdPersonCameraKind,
  strategy: StrategyCameraKind,
  'top-down': TopDownCameraKind,
  isometric: IsometricCameraKind,
  free: FreeCameraKind,
} as const;
export type RigKind = keyof typeof RIG_KINDS;

export const CAMERA_KINDS = [...Object.values(RIG_KINDS), CameraSettingsKind, CameraShakeKind];
