// The components the core defines (data contract 4.8), and worldTransform.

import { Matrix4 } from 'three';
import { defineComponent, t } from './schema.ts';
import { type Entity } from './entity.ts';
import { type World } from './world.ts';

/** Position, rotation and scale, local to the parent when there is one. All state. */
export const Transform = defineComponent('Transform', {
  position: t.vec3().state(),
  rotation: t.rot().state(),
  scale: t.vec3(1, 1, 1).state(),
});

/** The entity this one belongs to. Despawning the parent despawns this entity. A cycle throws. */
export const Parent = defineComponent('Parent', { entity: t.entity() }, { args: ['entity'] });

/** A name, unique within a level. Level rules find entities by it. */
export const Name = defineComponent('Name', { value: t.str() }, { args: ['value'] });

/** Set by `world.instantiate`: the prefab, the entity's place in the level file (or -1) and its fixed seed. */
export const Origin = defineComponent('Origin', {
  prefab: t.ref('prefab'),
  spawn: t.int(-1),
  seed: t.int(0),
});

/** The components every world has, in registration order. */
export const CORE_COMPONENTS = [Transform, Parent, Name, Origin];

/**
 * Writes an entity's transform in world space into `out` and returns it. An entity with no `Transform` counts as
 * the identity. The core computes this on demand, with no cache.
 */
export function worldTransform(world: World, entity: Entity, out: Matrix4 = new Matrix4()): Matrix4 {
  out.identity();
  const local = new Matrix4();
  let at = entity;
  for (let depth = 0; at !== 0 && world.isAlive(at); depth++) {
    if (depth > world.count) throw new Error(`Parent of entity ${entity} makes a cycle`);
    const tr = world.get(at, Transform);
    if (tr !== undefined) {
      local.compose(tr.position, tr.rotation, tr.scale);
      out.premultiply(local);
    }
    at = world.get(at, Parent)?.entity ?? 0;
  }
  return out;
}
