// The physics world (docs/design/E5-physics-and-character.md section 3): a Rapier world owned by one sim, kept in step
// with the entities' components. Components are the truth; Rapier's own state goes into the snapshot as bytes.

import { Quaternion, Vector3 } from 'three';
import { indexOf, Transform, type DataOf, type Entity, type World } from '../core/index.ts';
import { Shape } from '../scene/index.ts';
import { DungeonMap, dungeonPlan, Terrain, terrainHeights } from '../procgen/gen/index.ts';
import type {
  Ball, Capsule, Collider as RCollider, ColliderDesc, EventQueue, RigidBody as RBody, World as RWorld,
} from '@dimforge/rapier3d-deterministic-compat';
import { stepCharacter, type CastHit, type CharacterCaster } from './character.ts';
import { CharacterBody, Collider, RigidBody } from './components.ts';
import { Collision, Landed, Trigger } from './kinds.ts';
import { type LayerTable } from './layers.ts';
import { type Rapier } from './rapier.ts';

export interface PhysicsSettings {
  gravity: Vector3;
  skin: number;
  solverIterations: number;
}

/** What a ray or shape cast hit. */
export interface Hit {
  entity: Entity;
  point: Vector3;
  normal: Vector3;
  distance: number;
}

/** Which colliders a cast may hit. By default every solid one. */
export interface CastFilter {
  /** Only colliders on these layers. */
  layers?: readonly string[];
  /** Skip this entity's body. */
  exclude?: Entity;
  /** Hit sensors too. Default false. */
  sensors?: boolean;
  /** Hit dynamic bodies. Default true. */
  dynamic?: boolean;
}

/** Draws one debug line; the colour is 0xRRGGBB. */
export type LineSink = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: number) => void;

/** What the snapshot keeps for physics. */
export interface PhysicsSave {
  /** Rapier's snapshot, base64. */
  world: string;
  /** Each live body: entity and Rapier body handle. */
  records: [number, number][];
  /** Entities waiting to be rebuilt. */
  dirty: number[];
}

type BodyType = 'dynamic' | 'kinematic' | 'fixed';

interface Rec {
  entity: Entity;
  body: RBody;
  collider: RCollider | undefined;
  type: BodyType;
  /** For a character: the capsule it casts, `skin` thinner than its own. */
  cast: Capsule | undefined;
  height: number;
  groups: number;
  /** The last values the physics wrote, or read when the body was made. */
  pos: Vector3;
  rot: Quaternion;
  vel: Vector3;
  spin: Vector3;
}

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const DOWN = { x: 0, y: -1, z: 0 };
const NO_TRANSFORM = { position: new Vector3(), rotation: new Quaternion(), scale: new Vector3(1, 1, 1) } as const;

/** One sim's physics. Find it with `physicsOf(world)`. */
export class PhysicsWorld {
  /** Draw Rapier's debug lines each frame, through the sink the client half sets. */
  debug = false;
  /** Where debug lines go. The physics plugin's client half sets it. */
  lines: LineSink | undefined;
  readonly settings: PhysicsSettings;
  readonly layers: LayerTable;

  readonly #R: Rapier;
  readonly #world: World;
  readonly #hasShape: boolean;
  readonly #hasTerrain: boolean;
  #raw: RWorld;
  #events: EventQueue;
  readonly #records = new Map<Entity, Rec>();
  readonly #byCollider = new Map<number, Entity>();
  readonly #dirty = new Set<Entity>();
  #order: Rec[] = [];
  #orderStale = false;
  readonly #warned = new Set<Entity>();

  constructor(
    R: Rapier, world: World, settings: PhysicsSettings, layers: LayerTable, hasShape: boolean, hasTerrain = false,
  ) {
    this.#R = R;
    this.#world = world;
    this.settings = settings;
    this.layers = layers;
    this.#hasShape = hasShape;
    this.#hasTerrain = hasTerrain;
    this.#raw = this.#makeRaw();
    this.#events = new R.EventQueue(true);
  }

  /** How many Rapier bodies are alive. Leak checks expect 0 once every physics entity has gone. */
  get bodies(): number {
    return this.#raw.bodies.len();
  }

  /** The Rapier world, for what this module does not wrap. Do not keep it: restoring a snapshot replaces it. */
  get raw(): RWorld {
    return this.#raw;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Keeping bodies in step with components

  /** @internal A physics component was added: remake the entity's body at the next step. */
  mark(entity: Entity): void {
    this.#dirty.add(entity);
  }

  /** @internal A physics component is going: free the body now, so casts never hit it, and remake it if needed. */
  release(entity: Entity): void {
    this.#dirty.add(entity);
    const rec = this.#records.get(entity);
    if (rec === undefined) return;
    for (let k = 0; k < rec.body.numColliders(); k++) this.#byCollider.delete(rec.body.collider(k).handle);
    this.#raw.removeRigidBody(rec.body);
    this.#records.delete(entity);
    this.#orderStale = true;
  }

  /** Runs one physics tick: rebuild, push, step, pull, events, characters (design note 3.1). */
  step(): void {
    const world = this.#world;
    this.#rebuild();
    const order = this.#sorted();

    for (const rec of order) if (rec.cast === undefined) this.#push(rec);
    this.#raw.step(this.#events);
    for (const rec of order) if (rec.type === 'dynamic') this.#pull(rec);
    this.#drainEvents();

    const dt = world.dt;
    const feet = new Vector3();
    for (const rec of order) {
      if (rec.cast === undefined) continue;
      const body = world.get(rec.entity, CharacterBody);
      const tr = world.get(rec.entity, Transform);
      if (body === undefined || tr === undefined) continue;
      feet.copy(tr.position);
      const result = stepCharacter(this.#caster(rec), body, feet, this.settings.gravity.y, this.settings.skin, dt);
      tr.position.copy(feet);
      rec.body.setNextKinematicTranslation(feet);
      rec.pos.copy(feet);
      for (const p of result.pushes) {
        const parent = this.#raw.getCollider(p.collider)?.parent();
        if (parent?.isDynamic()) parent.applyImpulse(p.dir.multiplyScalar(p.impulse), true);
      }
      if (result.landed !== null) world.emit(Landed, { entity: rec.entity, speed: result.landed });
    }
  }

  #rebuild(): void {
    if (this.#dirty.size === 0) return;
    const list = [...this.#dirty].sort((a, b) => indexOf(a) - indexOf(b));
    this.#dirty.clear();
    for (const e of list) {
      if (this.#records.has(e)) this.release(e);
      this.#dirty.delete(e);
      this.#build(e);
    }
  }

  #sorted(): Rec[] {
    if (this.#orderStale) {
      this.#order = [...this.#records.values()].sort((a, b) => indexOf(a.entity) - indexOf(b.entity));
      this.#orderStale = false;
    }
    return this.#order;
  }

  #build(e: Entity): void {
    const world = this.#world;
    if (!world.isAlive(e)) return;
    const R = this.#R;
    const character = world.get(e, CharacterBody);
    const collider = world.get(e, Collider);
    const rb = world.get(e, RigidBody);
    // Something that moves needs a Transform to move; a fixed collider without one sits at the origin.
    const tr = world.get(e, Transform) ?? (character === undefined && (rb === undefined || rb.type === 'fixed')
      ? NO_TRANSFORM : undefined);
    if (tr === undefined) return;

    if (character !== undefined) {
      if ((collider !== undefined || rb !== undefined) && !this.#warned.has(e)) {
        this.#warned.add(e);
        console.warn(`entity ${e}: a character-body makes its own capsule, so its collider and rigid-body are ignored`);
      }
      const radius = Math.max(0.01, character.radius);
      const height = Math.max(2 * radius, character.height);
      const half = height / 2 - radius;
      const groups = this.layers.groups(character.layer);
      const body = this.#raw.createRigidBody(R.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(tr.position.x, tr.position.y, tr.position.z));
      const col = this.#raw.createCollider(R.ColliderDesc.capsule(half, radius).setTranslation(0, height / 2, 0)
        .setCollisionGroups(groups), body);
      const cast = new R.Capsule(half, Math.max(0.005, radius - this.settings.skin));
      this.#add({ entity: e, body, collider: col, type: 'kinematic', cast, height, groups, ...this.#readBack(e) });
      return;
    }
    if (collider === undefined && rb === undefined) {
      if (this.#hasTerrain && world.has(e, Terrain)) this.#buildTerrain(e, tr);
      else if (this.#hasTerrain && world.has(e, DungeonMap)) this.#buildDungeon(e, tr);
      return;
    }

    const type: BodyType = rb?.type ?? 'fixed';
    const desc = type === 'dynamic' ? R.RigidBodyDesc.dynamic()
      : type === 'kinematic' ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed();
    desc.setTranslation(tr.position.x, tr.position.y, tr.position.z).setRotation(tr.rotation);
    if (rb !== undefined) {
      desc.setGravityScale(rb.gravityScale).setLinearDamping(rb.linearDamping).setAngularDamping(rb.angularDamping)
        .setCcdEnabled(rb.ccd).setCanSleep(rb.canSleep);
      if (rb.lockRotation) desc.lockRotations();
      if (type === 'dynamic') {
        desc.setLinvel(rb.velocity.x, rb.velocity.y, rb.velocity.z);
        desc.setAngvel(rb.spin);
      }
    }
    const body = this.#raw.createRigidBody(desc);
    let col: RCollider | undefined;
    let groups = this.layers.groups('');
    if (collider !== undefined) {
      groups = this.layers.groups(collider.layer);
      const cdesc = this.#colliderDesc(e, collider, tr.scale);
      cdesc.setFriction(collider.friction).setRestitution(collider.restitution).setCollisionGroups(groups)
        .setSensor(collider.sensor);
      if (rb !== undefined && rb.mass > 0) cdesc.setMass(rb.mass);
      else cdesc.setDensity(collider.density);
      if (collider.events || collider.sensor) cdesc.setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
      // A sensor notices kinematic characters and fixed bodies too.
      if (collider.sensor) cdesc.setActiveCollisionTypes(R.ActiveCollisionTypes.ALL);
      col = this.#raw.createCollider(cdesc, body);
    }
    this.#add({ entity: e, body, collider: col, type, cast: undefined, height: 0, groups, ...this.#readBack(e) });
  }

  /** A generated terrain: a fixed heightfield from the heights in the results store (E7 design note 3.6). */
  #buildTerrain(e: Entity, tr: { position: Vector3 }): void {
    const terrain = terrainHeights(this.#world, e);
    if (terrain === undefined) {
      if (this.#world.has(e, Terrain) && !this.#warned.has(e)) {
        this.#warned.add(e);
        console.warn(`entity ${e}: its terrain's heights are not in the results store, so it has no collider`);
      }
      return;
    }
    const R = this.#R;
    const n = terrain.cells + 1;
    // Rapier reads a column-major matrix with rows along z and columns along x; the result is row-major by z.
    const heights = new Float32Array(n * n);
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) heights[x * n + z] = terrain.heights[z * n + x]!;
    const body = this.#raw.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(tr.position.x, tr.position.y, tr.position.z));
    const groups = this.layers.groups('');
    const desc = R.ColliderDesc.heightfield(terrain.cells, terrain.cells, heights,
      new R.Vector3(terrain.size, 1, terrain.size)).setCollisionGroups(groups);
    const col = this.#raw.createCollider(desc, body);
    this.#add({ entity: e, body, collider: col, type: 'fixed', cast: undefined, height: 0, groups, ...this.#readBack(e) });
  }

  /**
   * A dungeon built from a kit: one fixed body holding a box per wall run, floor run, post and doorway jamb, from the
   * plan (E12 design note 3.3). Without a kit, or with its result missing, it has no colliders.
   */
  #buildDungeon(e: Entity, tr: { position: Vector3 }): void {
    const plan = dungeonPlan(this.#world, e);
    if (plan === undefined) {
      if (this.#world.get(e, DungeonMap)!.kit !== '' && !this.#warned.has(e)) {
        this.#warned.add(e);
        console.warn(`entity ${e}: its dungeon's cells are not in the results store, so it has no colliders`);
      }
      return;
    }
    const R = this.#R;
    const body = this.#raw.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(tr.position.x, tr.position.y, tr.position.z));
    const groups = this.layers.groups('');
    let first: RCollider | undefined;
    for (const b of plan.solids) {
      const col = this.#raw.createCollider(R.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.cx, b.cy, b.cz)
        .setCollisionGroups(groups), body);
      first ??= col;
    }
    this.#add({ entity: e, body, collider: first, type: 'fixed', cast: undefined, height: 0, groups, ...this.#readBack(e) });
  }

  #colliderDesc(e: Entity, c: DataOf<(typeof Collider)['schema']>, scale: Vector3): ColliderDesc {
    const R = this.#R;
    let kind: string = c.shape;
    const size = new Vector3().copy(c.size);
    if (kind === 'auto') {
      const shape = this.#hasShape ? this.#world.get(e, Shape) : undefined;
      kind = shape?.kind ?? 'box';
      if (shape !== undefined) size.copy(shape.size);
    }
    size.multiply(scale);
    const o = c.offset;
    const r = Math.max(0.001, size.x / 2);
    const hy = Math.max(0.001, size.y / 2);
    switch (kind) {
      case 'icosahedron':
      case 'sphere': return R.ColliderDesc.ball(r).setTranslation(o.x, hy + o.y, o.z);
      case 'capsule': return R.ColliderDesc.capsule(Math.max(0, hy - r), r).setTranslation(o.x, hy + o.y, o.z);
      case 'cylinder': return R.ColliderDesc.cylinder(hy, r).setTranslation(o.x, hy + o.y, o.z);
      case 'cone': return R.ColliderDesc.cone(hy, r).setTranslation(o.x, hy + o.y, o.z);
      case 'plane': return R.ColliderDesc.cuboid(r, 0.05, Math.max(0.001, size.z / 2)).setTranslation(o.x, o.y - 0.05, o.z);
      default:
        return R.ColliderDesc.cuboid(r, hy, Math.max(0.001, size.z / 2)).setTranslation(o.x, hy + o.y, o.z);
    }
  }

  #readBack(e: Entity): Pick<Rec, 'pos' | 'rot' | 'vel' | 'spin'> {
    const tr = this.#world.get(e, Transform);
    const rb = this.#world.get(e, RigidBody);
    return {
      pos: tr?.position.clone() ?? new Vector3(),
      rot: tr?.rotation.clone() ?? new Quaternion(),
      vel: rb?.velocity.clone() ?? new Vector3(),
      spin: rb?.spin.clone() ?? new Vector3(),
    };
  }

  #add(rec: Rec): void {
    this.#records.set(rec.entity, rec);
    for (let k = 0; k < rec.body.numColliders(); k++) this.#byCollider.set(rec.body.collider(k).handle, rec.entity);
    this.#orderStale = true;
  }

  #push(rec: Rec): void {
    const world = this.#world;
    const tr = world.get(rec.entity, Transform);
    if (tr === undefined) return;
    const moved = !tr.position.equals(rec.pos) || !tr.rotation.equals(rec.rot);
    if (rec.type === 'fixed') {
      if (moved) {
        rec.body.setTranslation(tr.position, false);
        rec.body.setRotation(tr.rotation, false);
      }
    } else if (rec.type === 'kinematic') {
      if (moved) {
        rec.body.setNextKinematicTranslation(tr.position);
        rec.body.setNextKinematicRotation(tr.rotation);
      }
    } else {
      if (moved) {
        rec.body.setTranslation(tr.position, true);
        rec.body.setRotation(tr.rotation, true);
      }
      const rb = world.get(rec.entity, RigidBody);
      if (rb !== undefined) {
        if (!rb.velocity.equals(rec.vel)) rec.body.setLinvel(rb.velocity, true);
        if (!rb.spin.equals(rec.spin)) rec.body.setAngvel(rb.spin, true);
      }
    }
    if (moved) {
      rec.pos.copy(tr.position);
      rec.rot.copy(tr.rotation);
    }
  }

  #pull(rec: Rec): void {
    if (rec.body.isSleeping()) return;
    const world = this.#world;
    const tr = world.get(rec.entity, Transform);
    const rb = world.get(rec.entity, RigidBody);
    if (tr === undefined) return;
    const t = rec.body.translation();
    const q = rec.body.rotation();
    tr.position.set(t.x, t.y, t.z);
    tr.rotation.set(q.x, q.y, q.z, q.w);
    rec.pos.copy(tr.position);
    rec.rot.copy(tr.rotation);
    if (rb !== undefined) {
      const v = rec.body.linvel();
      const w = rec.body.angvel();
      rb.velocity.set(v.x, v.y, v.z);
      rb.spin.set(w.x, w.y, w.z);
      rec.vel.copy(rb.velocity);
      rec.spin.copy(rb.spin);
    }
  }

  #drainEvents(): void {
    const triggers: [Entity, Entity, boolean][] = [];
    const collisions: [Entity, Entity, boolean][] = [];
    this.#events.drainCollisionEvents((h1, h2, started) => {
      const e1 = this.#byCollider.get(h1);
      const e2 = this.#byCollider.get(h2);
      if (e1 === undefined || e2 === undefined) return;
      const s1 = this.#raw.getCollider(h1)?.isSensor() ?? false;
      const s2 = this.#raw.getCollider(h2)?.isSensor() ?? false;
      if (s1 || s2) {
        if (s1) triggers.push([e1, e2, started]);
        if (s2) triggers.push([e2, e1, started]);
      } else {
        collisions.push(indexOf(e1) < indexOf(e2) ? [e1, e2, started] : [e2, e1, started]);
      }
    });
    const byPair = (x: [Entity, Entity, boolean], y: [Entity, Entity, boolean]): number =>
      indexOf(x[0]) - indexOf(y[0]) || indexOf(x[1]) - indexOf(y[1]) || Number(x[2]) - Number(y[2]);
    for (const [a, b, started] of collisions.sort(byPair)) this.#world.emit(Collision, { a, b, started });
    for (const [sensor, other, entered] of triggers.sort(byPair)) this.#world.emit(Trigger, { sensor, other, entered });
  }

  #caster(rec: Rec): CharacterCaster {
    const R = this.#R;
    const raw = this.#raw;
    const half = rec.height / 2;
    const flags = R.QueryFilterFlags.EXCLUDE_SENSORS;
    const center = { x: 0, y: 0, z: 0 };
    return {
      cast(feet, dir, length): CastHit | null {
        center.x = feet.x; center.y = feet.y + half; center.z = feet.z;
        const hit = raw.castShape(center, IDENTITY, dir, rec.cast!, 0, length, false, flags, rec.groups, undefined,
          rec.body);
        if (hit === null) return null;
        const n = hit.normal1, p = hit.witness1;
        return {
          distance: hit.time_of_impact,
          normal: new Vector3(n.x, n.y, n.z),
          point: new Vector3(p.x, p.y, p.z),
          collider: hit.collider.handle,
          dynamic: hit.collider.parent()?.isDynamic() ?? false,
        };
      },
      down(origin, length) {
        const hit = raw.castRayAndGetNormal(new R.Ray(origin, DOWN), length, true, flags, rec.groups, undefined, rec.body);
        if (hit === null) return null;
        return { y: origin.y - hit.timeOfImpact, normalY: hit.normal.y };
      },
    };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Casts

  /** The first collider a ray from `from` along `dir` meets within `maxDistance`. */
  ray(from: Vector3, dir: Vector3, maxDistance: number, filter: CastFilter = {}): Hit | null {
    const d = dir.clone().normalize();
    const hit = this.#raw.castRayAndGetNormal(new this.#R.Ray(from, d), maxDistance, true, this.#flags(filter),
      this.layers.queryGroups(filter.layers), undefined, this.#excluded(filter));
    if (hit === null) return null;
    const entity = this.#byCollider.get(hit.collider.handle) ?? 0;
    return {
      entity,
      point: from.clone().addScaledVector(d, hit.timeOfImpact),
      normal: new Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      distance: hit.timeOfImpact,
    };
  }

  /** The first collider a ball of `radius` moving from `from` along `dir` meets within `maxDistance`. */
  sphereCast(from: Vector3, dir: Vector3, radius: number, maxDistance: number, filter: CastFilter = {}): Hit | null {
    const d = dir.clone().normalize();
    const hit = this.#raw.castShape(from, IDENTITY, d, this.#ball(radius), 0, maxDistance, true, this.#flags(filter),
      this.layers.queryGroups(filter.layers), undefined, this.#excluded(filter));
    if (hit === null) return null;
    return {
      entity: this.#byCollider.get(hit.collider.handle) ?? 0,
      point: new Vector3(hit.witness1.x, hit.witness1.y, hit.witness1.z),
      normal: new Vector3(hit.normal1.x, hit.normal1.y, hit.normal1.z),
      distance: hit.time_of_impact,
    };
  }

  /** Every entity whose collider overlaps a ball, in ascending order. */
  overlapSphere(center: Vector3, radius: number, filter: CastFilter = {}): Entity[] {
    const out = new Set<Entity>();
    this.#raw.intersectionsWithShape(center, IDENTITY, this.#ball(radius), (c) => {
      const e = this.#byCollider.get(c.handle);
      if (e !== undefined) out.add(e);
      return true;
    }, this.#flags(filter), this.layers.queryGroups(filter.layers), undefined, this.#excluded(filter));
    return [...out].sort((a, b) => indexOf(a) - indexOf(b));
  }

  /**
   * A probe for `engine.cameras.probe`: how far a ball of `radius` gets from `from` toward `to` before a fixed body
   * is in the way. Characters, dynamic bodies and sensors never stop the camera.
   */
  cameraProbe(): (from: Vector3, to: Vector3, radius?: number) => number {
    const dir = new Vector3();
    return (from, to, radius = 0.2) => {
      dir.subVectors(to, from);
      const length = dir.length();
      if (length < 1e-6) return length;
      dir.divideScalar(length);
      const R = this.#R;
      const flags = R.QueryFilterFlags.EXCLUDE_DYNAMIC | R.QueryFilterFlags.EXCLUDE_KINEMATIC
        | R.QueryFilterFlags.EXCLUDE_SENSORS;
      const hit = this.#raw.castShape(from, IDENTITY, dir, this.#ball(radius), 0, length, false, flags);
      return hit === null ? length : hit.time_of_impact;
    };
  }

  #flags(filter: CastFilter): number {
    const F = this.#R.QueryFilterFlags;
    let flags = 0;
    if (filter.sensors !== true) flags |= F.EXCLUDE_SENSORS;
    if (filter.dynamic === false) flags |= F.EXCLUDE_DYNAMIC;
    return flags;
  }

  #excluded(filter: CastFilter): RBody | undefined {
    return filter.exclude === undefined ? undefined : this.#records.get(filter.exclude)?.body;
  }

  readonly #balls = new Map<number, Ball>();
  #ball(radius: number): Ball {
    let ball = this.#balls.get(radius);
    if (ball === undefined) {
      ball = new this.#R.Ball(radius);
      if (this.#balls.size < 32) this.#balls.set(radius, ball);
    }
    return ball;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Debug lines, save and restore

  /** Sends Rapier's debug lines to `sink`. Reads the world only. */
  drawLines(sink: LineSink): void {
    const { vertices, colors } = this.#raw.debugRender();
    for (let i = 0, c = 0; i + 5 < vertices.length; i += 6, c += 8) {
      const rgb = (Math.round((colors[c] ?? 1) * 255) << 16) | (Math.round((colors[c + 1] ?? 1) * 255) << 8)
        | Math.round((colors[c + 2] ?? 1) * 255);
      sink(vertices[i]!, vertices[i + 1]!, vertices[i + 2]!, vertices[i + 3]!, vertices[i + 4]!, vertices[i + 5]!, rgb);
    }
  }

  save(): PhysicsSave {
    const records = this.#sorted().map((r): [number, number] => [r.entity, r.body.handle]);
    const dirty = [...this.#dirty].sort((a, b) => indexOf(a) - indexOf(b));
    return { world: toBase64(this.#raw.takeSnapshot()), records, dirty };
  }

  load(data: PhysicsSave): void {
    this.#raw.free();
    this.#events.free();
    this.#raw = this.#R.World.restoreSnapshot(fromBase64(data.world));
    this.#events = new this.#R.EventQueue(true);
    this.#records.clear();
    this.#byCollider.clear();
    this.#dirty.clear();
    this.#balls.clear();
    for (const [entity, handle] of data.records) {
      const body = this.#raw.getRigidBody(handle);
      const collider = body.numColliders() > 0 ? body.collider(0) : undefined;
      const character = this.#world.get(entity, CharacterBody);
      const rb = this.#world.get(entity, RigidBody);
      const col = this.#world.get(entity, Collider);
      let cast: Capsule | undefined;
      let height = 0;
      let groups = this.layers.groups(col?.layer ?? '');
      let type: BodyType = rb?.type ?? 'fixed';
      if (character !== undefined) {
        const radius = Math.max(0.01, character.radius);
        height = Math.max(2 * radius, character.height);
        cast = new this.#R.Capsule(height / 2 - radius, Math.max(0.005, radius - this.settings.skin));
        groups = this.layers.groups(character.layer);
        type = 'kinematic';
      }
      this.#add({ entity, body, collider, type, cast, height, groups, ...this.#readBack(entity) });
    }
    for (const e of data.dirty) this.#dirty.add(e);
  }

  /** Frees Rapier's memory. The world cannot be used afterwards. */
  dispose(): void {
    this.#raw.free();
    this.#events.free();
  }

  #makeRaw(): RWorld {
    const raw = new this.#R.World(this.settings.gravity);
    raw.timestep = this.#world.dt;
    raw.numSolverIterations = this.settings.solverIterations;
    return raw;
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
