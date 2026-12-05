// Blending between ticks (docs/design/E3-render-and-art.md section 5.2). The host keeps each viewed entity's world
// transform after the last tick and the one before, and draws in between. This is client state, never saved.

import { Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import { worldTransform, type Entity, type World } from '../core/index.ts';

interface Pose {
  position: Vector3;
  rotation: Quaternion;
  scale: Vector3;
}

interface Track {
  prev: Pose;
  curr: Pose;
}

const pose = (): Pose => ({ position: new Vector3(), rotation: new Quaternion(), scale: new Vector3(1, 1, 1) });

function copyPose(to: Pose, from: Pose): void {
  to.position.copy(from.position);
  to.rotation.copy(from.rotation);
  to.scale.copy(from.scale);
}

export class Blender {
  /** A move longer than this in one tick jumps instead of sliding, in metres. */
  snapDistance: number;
  readonly #tracks = new Map<Entity, Track>();
  readonly #matrix = new Matrix4();

  constructor(snapDistance = 2) {
    this.snapDistance = snapDistance;
  }

  get size(): number {
    return this.#tracks.size;
  }

  /** After a tick: the current pose becomes the previous one, and the world gives the new current pose. */
  capture(world: World, entities: Iterable<Entity>): void {
    for (const e of entities) {
      const track = this.#tracks.get(e);
      if (track === undefined) {
        this.#start(world, e);
        continue;
      }
      copyPose(track.prev, track.curr);
      this.#read(world, e, track.curr);
    }
  }

  /** Places `object` at the entity's pose `alpha` of the way from the previous tick to the current one. */
  place(world: World, e: Entity, object: Object3D, alpha: number): void {
    const track = this.#tracks.get(e) ?? this.#start(world, e);
    const { prev, curr } = track;
    if (prev.position.distanceTo(curr.position) > this.snapDistance) {
      object.position.copy(curr.position);
      object.quaternion.copy(curr.rotation);
      object.scale.copy(curr.scale);
      return;
    }
    object.position.lerpVectors(prev.position, curr.position, alpha);
    object.quaternion.slerpQuaternions(prev.rotation, curr.rotation, alpha);
    object.scale.lerpVectors(prev.scale, curr.scale, alpha);
  }

  /** Forgets entities that are not in `keep`. */
  prune(keep: (e: Entity) => boolean): void {
    for (const e of this.#tracks.keys()) if (!keep(e)) this.#tracks.delete(e);
  }

  clear(): void {
    this.#tracks.clear();
  }

  #start(world: World, e: Entity): Track {
    const track = { prev: pose(), curr: pose() };
    this.#read(world, e, track.curr);
    copyPose(track.prev, track.curr);
    this.#tracks.set(e, track);
    return track;
  }

  #read(world: World, e: Entity, out: Pose): void {
    if (!world.isAlive(e)) return;
    worldTransform(world, e, this.#matrix).decompose(out.position, out.rotation, out.scale);
  }
}
