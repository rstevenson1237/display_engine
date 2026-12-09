// The physics plugin (docs/design/E5-physics-and-character.md sections 1 and 3). `await physicsPlugin()` loads Rapier
// and returns the plugin; content configs list `physicsContent`, which has the same name and no Rapier.

import { Vector3 } from 'three';
import { defineResource, defineSystem, type Component, type Plugin, type Sim, type World } from '../core/index.ts';
import { ContentRef } from '../content/index.ts';
import { DungeonMap, Terrain } from '../procgen/gen/index.ts';
import { Shape } from '../scene/index.ts';
import { CharacterBody, Collider, RigidBody } from './components.ts';
import { PhysicsLayerKind, PhysicsSettingsKind, physicsContent } from './kinds.ts';
import { layerTable } from './layers.ts';
import { loadRapier } from './rapier.ts';
import { PhysicsWorld, type PhysicsSave, type PhysicsSettings } from './world.ts';

/** Holds the sim's physics world. Not saved as data: the plugin's `save` keeps Rapier's own bytes. */
export const PhysicsRef = defineResource('Physics', () => ({ physics: undefined as PhysicsWorld | undefined }));

/** The sim's physics world, for casts and settings. Throws when the physics plugin is not installed. */
export function physicsOf(world: World): PhysicsWorld {
  const physics = world.resource(PhysicsRef).physics;
  if (physics === undefined) throw new Error('the physics plugin is not set up: list `await physicsPlugin()` in the sim');
  return physics;
}

export const physicsSystem = defineSystem({
  name: 'physics',
  stage: 'physics',
  run(world) {
    physicsOf(world).step();
  },
});

/** Draws Rapier's debug lines while `physics.debug` is on. Reads the world only. */
export const physicsDebugSystem = defineSystem({
  name: 'physics-debug',
  stage: 'render',
  run(world) {
    const physics = physicsOf(world);
    if (physics.debug && physics.lines !== undefined) physics.drawLines(physics.lines);
  },
});

/** The part of the render host that the physics plugin's client half uses. Structural, so physics names no render type. */
export interface PhysicsHost {
  readonly world: World;
  readonly cameras: { probe: ((from: Vector3, to: Vector3, radius?: number) => number) | undefined };
  readonly debug: { line(a: Vector3, b: Vector3, color?: number): void };
}

export interface PhysicsPlugin extends Plugin {
  /** The client half: sets the camera probe and the debug line sink. The render host calls it. */
  client(engine: PhysicsHost): { dispose(): void };
}

function settingsFor(sim: Sim): { settings: PhysicsSettings; layers: Map<string, string[]> } {
  const settings = createSettings();
  const layers = new Map<string, string[]>();
  if (sim.registry.resources.includes(ContentRef)) {
    const content = sim.world.resource(ContentRef).content;
    if (content !== undefined) {
      if (content.has(PhysicsSettingsKind, 'default')) {
        const s = content.get(PhysicsSettingsKind, 'default');
        settings.gravity.copy(s.gravity);
        settings.skin = s.skin;
        settings.solverIterations = s.solverIterations;
      }
      for (const id of content.ids(PhysicsLayerKind)) layers.set(id, [...content.get(PhysicsLayerKind, id).ignores]);
    }
  }
  return { settings, layers };
}

function createSettings(): PhysicsSettings {
  const d = PhysicsSettingsKind;
  return {
    gravity: d.schema.gravity.create(),
    skin: d.schema.skin.create(),
    solverIterations: d.schema.solverIterations.create(),
  };
}

/** Loads Rapier and returns the physics plugin. One plugin serves any number of sims. */
export async function physicsPlugin(): Promise<PhysicsPlugin> {
  const R = await loadRapier();
  return {
    ...physicsContent,
    resources: [PhysicsRef],
    systems: [physicsSystem, physicsDebugSystem],
    setup(sim) {
      const { settings, layers } = settingsFor(sim);
      const hasShape = sim.registry.components.includes(Shape);
      const hasTerrain = sim.registry.components.includes(Terrain);
      const physics = new PhysicsWorld(R, sim.world, settings, layerTable(layers), hasShape, hasTerrain);
      sim.world.resource(PhysicsRef).physics = physics;
      for (const c of [RigidBody, Collider, CharacterBody] as Component<any>[]) {
        sim.world.onAdd(c, (e) => physics.mark(e));
        sim.world.onRemove(c, (e) => physics.release(e));
      }
      if (hasTerrain) {
        for (const c of [Terrain, DungeonMap] as Component<any>[]) {
          sim.world.onAdd(c, (e) => physics.mark(e));
          sim.world.onRemove(c, (e) => physics.release(e));
        }
      }
    },
    save(sim) {
      return physicsOf(sim.world).save() as unknown;
    },
    load(sim, data) {
      physicsOf(sim.world).load(data as PhysicsSave);
    },
    client(engine) {
      const physics = physicsOf(engine.world);
      const a = new Vector3(), b = new Vector3();
      const ownProbe = engine.cameras.probe === undefined;
      if (ownProbe) engine.cameras.probe = physics.cameraProbe();
      physics.lines = (ax, ay, az, bx, by, bz, color) => engine.debug.line(a.set(ax, ay, az), b.set(bx, by, bz), color);
      return {
        dispose() {
          physics.lines = undefined;
          if (ownProbe) engine.cameras.probe = undefined;
        },
      };
    },
  };
}
