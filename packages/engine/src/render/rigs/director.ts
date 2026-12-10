// The camera director, `engine.cameras` (docs/design/E4-input-and-cameras.md section 3.3). It runs the active rig each
// frame, blends from the last pose when the rig changes, and adds shake. It reads input through `ControlSource`, so
// render never imports the input module. Client state only: nothing here is saved or reaches the world.

import { Vector3 } from 'three';
import { type Entity, type Kind } from '../../core/index.ts';
import { type Content } from '../../content/index.ts';
import { CameraSettingsKind, CameraShakeKind, RIG_KINDS, type RigKind } from '../../scene/index.ts';
import {
  blendPose, copyPose, noInput, pose, startRig, stepRig, type CameraPose, type Probe, type RigInput, type RigSettings,
  type RigState, type TargetPose,
} from './rigs.ts';
import { Shake } from './shake.ts';

/** Named input, as the input module provides it. Unknown names read as zero. */
export interface ControlSource {
  axis(name: string): { value: number; delta: number };
  axis2(name: string): { x: number; y: number; dx: number; dy: number };
}

export interface UseOptions {
  /** The entity the rig follows. */
  target?: Entity;
  /** Seconds to blend from the current camera. Default `camera-settings.blend`; 0 cuts. */
  blend?: number;
}

interface Active {
  id: string;
  kind: RigKind;
  target: Entity;
}

export class CameraDirector {
  /** E5's camera collision: how far the third-person arm may reach before something is in the way. */
  probe: Probe | undefined;
  /** Multiplies the shake; 0 turns it off, for reduced motion. */
  shakeScale = 1;

  readonly #content: Content;
  #focus: Vector3 | null = null;
  readonly #states = new Map<string, RigState>();
  readonly #shake = new Shake();
  readonly #from = pose();
  readonly #live = pose();
  readonly #out = pose();
  readonly #drawn = pose();
  #active: Active | undefined;
  #blendTime = 0;
  #blendLeft = 0;
  #hasPose = false;
  #lock: Vector3 | null = null;
  readonly #nudge = { x: 0, y: 0 };

  constructor(content: Content) {
    this.#content = content;
  }

  /** The active rig's id, or null when the game moves the camera itself. */
  get active(): string | null {
    return this.#active?.id ?? null;
  }

  get kind(): RigKind | null {
    return this.#active?.kind ?? null;
  }

  /** The active rig's yaw: turn camera-relative movement by it. 0 when manual. */
  get yaw(): number {
    return this.#active === undefined ? 0 : this.#states.get(this.#active.id)?.yaw ?? 0;
  }

  get pitch(): number {
    return this.#active === undefined ? 0 : this.#states.get(this.#active.id)?.pitch ?? 0;
  }

  /** The active rig's state, or undefined. */
  get state(): Readonly<RigState> | undefined {
    return this.#active === undefined ? undefined : this.#states.get(this.#active.id);
  }

  /** True while blending from the last rig. */
  get blending(): boolean {
    return this.#blendLeft > 0;
  }

  get trauma(): number {
    return this.#shake.trauma;
  }

  /** The rig kind that has a record with this id. */
  kindOf(id: string): RigKind {
    for (const [kind, k] of Object.entries(RIG_KINDS) as [RigKind, (typeof RIG_KINDS)[RigKind]][]) {
      if (this.#content.ids(k).includes(id)) return kind;
    }
    const known = Object.values(RIG_KINDS).flatMap((k) => this.#content.ids(k));
    throw new Error(`no camera rig "${id}" in the content. Known: ${known.join(', ') || '(none)'}`);
  }

  /** Makes a rig active, or with null hands the camera back to the game. */
  use(id: string | null, options: UseOptions = {}): void {
    if (id === null) {
      this.#active = undefined;
      this.#blendLeft = 0;
      return;
    }
    const kind = this.kindOf(id);
    this.#active = { id, kind, target: options.target ?? 0 };
    const blend = options.blend ?? this.#content.get(CameraSettingsKind, 'default').blend;
    if (this.#hasPose && blend > 0) {
      copyPose(this.#from, this.#out);
      this.#blendTime = this.#blendLeft = blend;
    } else {
      this.#blendLeft = 0;
    }
  }

  /**
   * Keeps a point in view: the third-person rig turns its yaw toward it each frame (E13 target lock). Null releases it.
   * The point is copied.
   */
  lockOn(point: Vector3 | null): void {
    if (point === null) this.#lock = null;
    else (this.#lock ??= new Vector3()).copy(point);
  }

  /**
   * Moves the active rig's focus to a point on the ground, as a strategy minimap or a control group recall does (E14).
   * Rigs that follow a target move back to it next frame. Applied at the next update when the rig has no state yet.
   */
  focusOn(point: Vector3): void {
    const active = this.#active;
    if (active === undefined) return;
    const state = this.#states.get(active.id);
    if (state === undefined) (this.#focus ??= new Vector3()).copy(point);
    else state.focus.copy(point);
  }

  /**
   * Adds to the active rig's move input for the next update only, -1 to 1 on each axis, as a strategy view's edge
   * panning does when the pointer rests at the edge of the screen (E14 review). Summed with the `move` axis and
   * clamped to its range.
   */
  nudge(x: number, y: number): void {
    this.#nudge.x += x;
    this.#nudge.y += y;
  }

  /** The locked point, or null. */
  get locked(): Readonly<Vector3> | null {
    return this.#lock;
  }

  /** Forgets a rig's state, so its next use starts afresh. With no id, forgets every rig. */
  reset(id?: string): void {
    if (id === undefined) this.#states.clear();
    else this.#states.delete(id);
  }

  /** Starts a shake: a `camera-shake` id, or a trauma amount from 0 to 1. */
  shake(shake: string | number): void {
    this.#shake.add(typeof shake === 'number' ? shake : this.#content.get(CameraShakeKind, shake).trauma);
  }

  /**
   * Runs one frame. Returns the pose to draw (reused next frame), or undefined when the camera is manual. `targetPose` places an entity by
   * the tick blend, or gives undefined when it has gone.
   */
  update(dt: number, controls: ControlSource | undefined, targetPose: (e: Entity) => TargetPose | undefined):
  CameraPose | undefined {
    const active = this.#active;
    if (active === undefined) return undefined;
    const settings = this.#content.get(RIG_KINDS[active.kind] as Kind, active.id) as unknown as RigSettings;
    const target = active.target !== 0 ? targetPose(active.target) : undefined;
    let state = this.#states.get(active.id);
    if (state === undefined) this.#states.set(active.id, (state = startRig(active.kind, settings, target)));
    if (this.#focus !== null) { state.focus.copy(this.#focus); this.#focus = null; }

    const input = readInput(settings, controls);
    input.lock = this.#lock;
    if (this.#nudge.x !== 0 || this.#nudge.y !== 0) {
      input.move = {
        x: Math.max(-1, Math.min(1, input.move.x + this.#nudge.x)), y: Math.max(-1, Math.min(1, input.move.y + this.#nudge.y)),
      };
      this.#nudge.x = this.#nudge.y = 0;
    }
    stepRig(active.kind, state, settings, input, target, dt, this.#live, this.probe);
    if (this.#blendLeft > 0) {
      this.#blendLeft = Math.max(0, this.#blendLeft - dt);
      blendPose(this.#from, this.#live, 1 - this.#blendLeft / this.#blendTime, this.#out);
    } else {
      copyPose(this.#out, this.#live);
    }
    this.#hasPose = true;

    const shakeSettings = this.#content.get(CameraSettingsKind, 'default');
    this.#shake.step(dt, shakeSettings);
    const drawn = copyPose(this.#drawn, this.#out);
    this.#shake.apply(drawn, shakeSettings, this.shakeScale);
    return drawn;
  }
}

function readInput(settings: RigSettings, controls: ControlSource | undefined): RigInput {
  const input = noInput();
  if (controls === undefined) return input;
  if (settings.look !== '') input.look = controls.axis2(settings.look);
  if (settings.move !== '') input.move = controls.axis2(settings.move);
  if (settings.zoom !== '') input.zoom = controls.axis(settings.zoom);
  if (settings.turn !== '') input.turn = controls.axis(settings.turn);
  return input;
}
