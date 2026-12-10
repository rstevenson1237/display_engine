// The nav plugin (docs/design/E10-navigation-and-ai.md sections 1, 2.4, 2.6 and 4). `await navPlugin()` loads Recast
// and returns the plugin; content configs list `navContent`, which has the same name and no Recast.

import { Vector3 } from 'three';
import {
  createData, defineResource, defineSystem, fnv64, Origin, sameAtan2, sameCos, sameHypot, sameSin, setYaw, t, Transform, type Entity, type Plugin, type Sim, type World,
} from '../core/index.ts';
import { ContentRef, defineAction } from '../content/index.ts';
import { DungeonMap, dungeonPlan, Grounds } from '../procgen/gen/index.ts';
import { Shape } from '../scene/index.ts';
import { CharacterBody } from '../physics/components.ts';
import { bakeGrid, meshGeometry, solids, solidsKey, type BakeContext } from './bake.ts';
import {
  NAV_COMPONENTS, NAV_EVENTS, NAV_KINDS, NavAgent, NavArrived, NavFailed, NavGridArea, NavMeshArea, NavObstacle,
  NavSettingsKind,
} from './components.ts';
import { FlowCache } from './flow.ts';
import { type NavGrid } from './grid.ts';
import { loadRecast, MeshNav } from './mesh.ts';

/** Draws one debug line. The render host's debug lines, through the client half. */
export type NavLineSink = (a: Vector3, b: Vector3, color: number) => void;

/** Everything nav derives from the level. None of it is saved: it is baked again after a restore. */
export class NavState {
  readonly grids = new Map<Entity, NavGrid>();
  readonly meshes = new Map<Entity, MeshNav>();
  /** Why a mesh failed to bake, by entity. */
  readonly meshErrors = new Map<Entity, string>();
  readonly flows = new FlowCache();
  plansPerTick = 32;
  /** Bake every area again at the next `nav-bake`. */
  dirty = true;
  #key = '';
  ctx: BakeContext = { hasShape: false, hasTerrain: false };
  /** True when the sim can bake meshes: Recast is loaded. */
  recast = false;
  /** Draw the debug lines while on. */
  debug = false;
  lines: NavLineSink | undefined;
  /** True when the sim has character bodies, which agents then drive. */
  hasBody = false;
  /** Searches made, for tests and the budget. */
  plans = 0;

  /** The first grid holding a point, in entity order. */
  gridAt(x: number, z: number): NavGrid | undefined {
    for (const g of this.grids.values()) if (g.contains(x, z)) return g;
    return undefined;
  }

  /** The first mesh, in entity order. */
  get mesh(): MeshNav | undefined {
    for (const m of this.meshes.values()) return m;
    return undefined;
  }

  /** What a bake depends on: the solids, the areas, dungeon maps and terrain. */
  #keyOf(world: World, list = solids(world, this.ctx)): string {
    const terrains = this.ctx.hasTerrain ? [...world.resource(Grounds).keys()].join(',') : '';
    const dungeons = this.ctx.hasTerrain ? world.query(DungeonMap).entities().filter((e) => world.get(e, DungeonMap)!.navCell > 0) : [];
    return `${solidsKey(list)}#${world.query(NavGridArea).entities().join(',')}#${dungeons.join(',')}`
      + `#${world.query(NavMeshArea).entities().join(',')}#${terrains}`;
  }

  /** True when the world's areas and solids are the ones the last bake saved in `NavVersions`. */
  bakedNow(world: World): boolean {
    return world.resource(NavVersions).baked === fnv64(this.#keyOf(world));
  }

  /** Bakes every area now if anything changed. Systems call it; tests may too. */
  bake(world: World): void {
    const list = solids(world, this.ctx);
    const key = this.#keyOf(world, list);
    if (!this.dirty && key === this.#key) return;
    const dungeons = this.ctx.hasTerrain ? world.query(DungeonMap).entities().filter((e) => world.get(e, DungeonMap)!.navCell > 0) : [];
    this.dirty = false;
    this.#key = key;
    // Fresh grids start at version 0, so the saved versions start over too.
    world.resource(NavVersions).grids = [];
    world.resource(NavVersions).baked = fnv64(key);
    for (const g of this.grids.values()) this.flows.forget(g);
    this.grids.clear();
    for (const m of this.meshes.values()) m.dispose();
    this.meshes.clear();
    this.meshErrors.clear();
    const at = new Vector3();
    for (const e of world.query(NavGridArea)) {
      at.set(0, 0, 0);
      const tr = world.get(e, Transform);
      if (tr !== undefined) at.copy(tr.position);
      this.grids.set(e, bakeGrid(world, this.ctx, world.get(e, NavGridArea)!, at, list));
    }
    // A dungeon built from a kit bakes its own grid over its cells (E12 design note 3).
    for (const e of dungeons) {
      if (dungeonPlan(world, e) === undefined) continue;
      const map = world.get(e, DungeonMap)!;
      at.copy(world.get(e, Transform)?.position ?? at.set(0, 0, 0));
      const area = createData(NavGridArea.schema, { cell: map.navCell });
      area.size.set(map.cols * map.cell, map.rows * map.cell);
      this.grids.set(e, bakeGrid(world, this.ctx, area, at, list));
    }
    if (!this.recast) return;
    for (const e of world.query(NavMeshArea)) {
      const area = world.get(e, NavMeshArea)!;
      const tr = world.get(e, Transform);
      const base = tr?.position ?? new Vector3();
      const min = new Vector3(base.x - area.size.x / 2, base.y - 0.5, base.z - area.size.z / 2);
      const max = new Vector3(base.x + area.size.x / 2, base.y + area.size.y, base.z + area.size.z / 2);
      const { positions, indices } = meshGeometry(world, this.ctx, list, min, max, Math.max(area.cell * 4, 0.5));
      const built = MeshNav.build(positions, indices, area, min, max);
      if (typeof built === 'string') this.meshErrors.set(e, built);
      else this.meshes.set(e, built);
    }
  }

  dispose(): void {
    for (const m of this.meshes.values()) m.dispose();
    this.meshes.clear();
    this.grids.clear();
    this.flows.clear();
  }
}

/** Holds the sim's nav state. Made by a function, so it is not saved. */
export const NavRef = defineResource('Nav', () => ({ nav: undefined as NavState | undefined }));

/** The sim's nav state. Throws when the nav plugin is not installed. */
export function navOf(world: World): NavState {
  const nav = world.resource(NavRef).nav;
  if (nav === undefined) throw new Error('the nav plugin is not set up: list `await navPlugin()` in the sim');
  return nav;
}

/** Sends an agent to a point. It plans in the next `nav-plan`. */
export function setGoal(world: World, entity: Entity, goal: Vector3): void {
  const a = world.need(entity, NavAgent);
  a.goal.copy(goal);
  a.moving = true;
  a.arrived = false;
  a.replan = true;
  a.path = [];
  a.waypoint = 0;
}

/** Stops an agent where it stands. */
export function stopAgent(world: World, entity: Entity): void {
  const a = world.need(entity, NavAgent);
  a.moving = false;
  a.replan = false;
  a.path = [];
  a.waypoint = 0;
  a.wanted.set(0, 0, 0);
  a.velocity.set(0, 0, 0);
}

function fail(world: World, e: Entity): void {
  stopAgent(world, e);
  world.get(e, NavAgent)!.arrived = false;
  world.emit(NavFailed, { entity: e });
}

/** Ends an agent's walk at its goal. */
export function arrive(world: World, e: Entity): void {
  stopAgent(world, e);
  world.get(e, NavAgent)!.arrived = true;
  world.emit(NavArrived, { entity: e });
}

export const navBakeSystem = defineSystem({
  name: 'nav-bake',
  stage: 'before',
  run(world) {
    navOf(world).bake(world);
  },
});

/**
 * Each grid's obstacle version, by the entity that holds its area. Saved, so agents that compare their path's version
 * with the grid's see the same thing after a restore (E14).
 */
export const NavVersions = defineResource('NavVersions', {
  grids: t.list(t.struct({ area: t.entity(), version: t.int(0) })),
  /**
   * The hash of what the last bake depended on. A game saved after its areas or solids changed but before the next
   * bake, as a replay that starts as a level loads is, bakes in its first tick after a restore too, as the unbroken run
   * did (E15).
   */
  baked: t.str('').state(),
});

/** Marks the cells each obstacle covers; with `bump`, a grid whose cover changed counts a new version. */
function coverObstacles(world: World, nav: NavState, bump: boolean): void {
  const obstacles = world.query(NavObstacle, Transform).entities();
  for (const [area, grid] of nav.grids) {
    if (obstacles.length === 0 && grid.version === 0) continue;
    const cover = new Uint16Array(grid.size);
    for (const e of obstacles) {
      const tr = world.get(e, Transform)!;
      const p = tr.position;
      const ob = world.get(e, NavObstacle)!;
      const box = ob.size.x > 0 && ob.size.y > 0;
      const r = ob.radius;
      // A box turned a quarter (or three quarters) swaps its sides.
      const q = tr.rotation;
      const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const hx = box ? (Math.abs(fx) > Math.abs(fz) ? ob.size.y : ob.size.x) / 2 : r;
      const hz = box ? (Math.abs(fx) > Math.abs(fz) ? ob.size.x : ob.size.y) / 2 : r;
      if (!grid.contains(p.x, p.z) && !grid.contains(p.x + hx, p.z + hz) && !grid.contains(p.x - hx, p.z - hz)) continue;
      const c = grid.cell;
      const cx0 = Math.max(0, Math.floor((p.x - hx - grid.x0) / c)), cx1 = Math.min(grid.width - 1, Math.floor((p.x + hx - grid.x0) / c));
      const cz0 = Math.max(0, Math.floor((p.z - hz - grid.z0) / c)), cz1 = Math.min(grid.depth - 1, Math.floor((p.z + hz - grid.z0) / c));
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const i = cz * grid.width + cx;
          const dx = grid.centerX(i) - p.x, dz = grid.centerZ(i) - p.z;
          const inside = box ? Math.abs(dx) <= hx && Math.abs(dz) <= hz : sameHypot(dx, dz) <= r;
          if (inside) cover[i] = cover[i]! + 1;
        }
      }
    }
    let changed = false;
    for (let i = 0; i < cover.length; i++) if (cover[i] !== grid.obstacles[i]) { changed = true; break; }
    if (changed) {
      grid.obstacles = cover;
      if (bump) {
        grid.version++;
        const saved = world.resource(NavVersions).grids;
        const row = saved.find((r) => r.area === area);
        if (row !== undefined) row.version = grid.version;
        else saved.push({ area, version: grid.version });
      }
    }
  }
}

export const navObstacleSystem = defineSystem({
  name: 'nav-obstacles',
  stage: 'before',
  after: ['nav-bake'],
  run(world) {
    const nav = navOf(world);
    if (nav.grids.size === 0) return;
    coverObstacles(world, nav, true);
  },
});

const here = new Vector3();

export const navPlanSystem = defineSystem({
  name: 'nav-plan',
  stage: 'step',
  run(world) {
    const nav = navOf(world);
    let planned = 0;
    for (const e of world.query(NavAgent, Transform)) {
      const a = world.get(e, NavAgent)!;
      if (!a.moving) continue;
      here.copy(world.get(e, Transform)!.position);
      // A path agent whose grid changed checks the rest of its path, and plans again if it is now blocked.
      if (a.mode === 'path' && !a.replan) {
        const grid = nav.gridAt(here.x, here.z);
        if (grid !== undefined && grid.version !== a.version) {
          a.version = grid.version;
          let x = here.x, z = here.z;
          for (let k = a.waypoint; k < a.path.length; k++) {
            const p = a.path[k]!;
            if (!grid.lineOpen(x, z, p.x, p.z) && grid.open(grid.cellAt(x, z))) { a.replan = true; break; }
            x = p.x; z = p.z;
          }
        }
      }
      if (!a.replan || planned >= nav.plansPerTick) continue;
      planned++;
      nav.plans++;
      a.replan = false;
      a.path = [];
      a.waypoint = 0;
      if (a.mode === 'mesh') {
        const mesh = nav.mesh;
        const found = mesh?.findPath(here, a.goal, a.arrive) ?? null;
        if (found === null) { fail(world, e); continue; }
        a.path = found.points;
        if (!found.complete) world.emit(NavFailed, { entity: e });
        continue;
      }
      const grid = nav.gridAt(here.x, here.z);
      if (grid === undefined) { fail(world, e); continue; }
      a.version = grid.version;
      if (a.mode === 'path') {
        const found = grid.findPath(here.x, here.z, a.goal.x, a.goal.z);
        if (found === null) { fail(world, e); continue; }
        a.path = found.map((p) => new Vector3(p.x, p.y, p.z));
      } else if (grid.nearestOpen(grid.cellAt(a.goal.x, a.goal.z)) < 0) {
        fail(world, e);
      }
    }
  },
});

const dir = { x: 0, z: 0 };

export const navFollowSystem = defineSystem({
  name: 'nav-follow',
  stage: 'step',
  after: ['nav-plan'],
  run(world, dt) {
    const nav = navOf(world);
    for (const e of world.query(NavAgent, Transform)) {
      const a = world.get(e, NavAgent)!;
      if (!a.moving) { a.wanted.set(0, 0, 0); continue; }
      if (a.replan) { a.wanted.set(0, 0, 0); continue; }
      const p = world.get(e, Transform)!.position;
      const toGoal = sameHypot(a.goal.x - p.x, a.goal.z - p.z);
      if (toGoal <= a.arrive) { arrive(world, e); continue; }
      const slow = Math.min(1, toGoal / Math.max(1e-6, a.speed * 0.3));
      if (a.mode === 'flow') {
        const grid = nav.gridAt(p.x, p.z);
        if (grid === undefined) { fail(world, e); continue; }
        const goalCell = grid.nearestOpen(grid.cellAt(a.goal.x, a.goal.z));
        if (goalCell < 0) { fail(world, e); continue; }
        const own = grid.cellAt(p.x, p.z);
        if (own === goalCell || grid.lineOpen(p.x, p.z, a.goal.x, a.goal.z)) {
          dir.x = (a.goal.x - p.x) / toGoal;
          dir.z = (a.goal.z - p.z) / toGoal;
        } else if (!nav.flows.get(grid, goalCell).sample(p.x, p.z, dir)) {
          // Pushed onto a blocked cell, or cut off: head for the nearest open cell and try again next tick.
          const near = grid.nearestOpen(own);
          if (near < 0 || near === own) { fail(world, e); continue; }
          const dx = grid.centerX(near) - p.x, dz = grid.centerZ(near) - p.z;
          const len = sameHypot(dx, dz) || 1;
          dir.x = dx / len; dir.z = dz / len;
        }
        a.wanted.set(dir.x * a.speed * slow, 0, dir.z * a.speed * slow);
        continue;
      }
      // Path and mesh agents: move past waypoints that are close, then head for the next.
      const reach = Math.max(a.radius, a.speed * dt);
      while (a.waypoint < a.path.length - 1
        && sameHypot(a.path[a.waypoint]!.x - p.x, a.path[a.waypoint]!.z - p.z) <= reach) a.waypoint++;
      const target = a.path[a.waypoint];
      if (target === undefined) { fail(world, e); continue; }
      const dx = target.x - p.x, dz = target.z - p.z;
      const len = sameHypot(dx, dz);
      if (a.waypoint === a.path.length - 1 && len <= a.arrive) {
        // The end of a partial path: stop there. A complete path ends at the goal and arrives above.
        stopAgent(world, e);
        continue;
      }
      const speed = a.speed * slow;
      a.wanted.set(len > 1e-6 ? (dx / len) * speed : 0, 0, len > 1e-6 ? (dz / len) * speed : 0);
      if (a.mode === 'mesh' && len > 1e-6) a.wanted.y = ((target.y - p.y) / len) * speed;
    }
  },
});

export const navMoveSystem = defineSystem({
  name: 'nav-move',
  stage: 'step',
  after: ['nav-follow'],
  run(world, dt) {
    const nav = navOf(world);
    const hasBody = nav.hasBody;
    for (const e of world.query(NavAgent, Transform)) {
      const a = world.get(e, NavAgent)!;
      const v = a.velocity;
      if (a.accel > 0) {
        const dx = a.wanted.x - v.x, dy = a.wanted.y - v.y, dz = a.wanted.z - v.z;
        const len = sameHypot(dx, dy, dz), max = a.accel * dt;
        if (len <= max) v.copy(a.wanted);
        else v.set(v.x + (dx / len) * max, v.y + (dy / len) * max, v.z + (dz / len) * max);
      } else {
        v.copy(a.wanted);
      }
      const flat = sameHypot(v.x, v.z);
      if (flat > a.speed) { v.x *= a.speed / flat; v.z *= a.speed / flat; }
      const tr = world.get(e, Transform)!;
      const body = hasBody ? world.get(e, CharacterBody) : undefined;
      if (body !== undefined) {
        body.move.set(v.x, 0, v.z);
      } else if (flat > 1e-9 || Math.abs(v.y) > 1e-9) {
        const p = tr.position;
        const nx = p.x + v.x * dt, nz = p.z + v.z * dt;
        const grid = a.mode === 'mesh' ? undefined : nav.gridAt(p.x, p.z);
        if (grid === undefined) {
          p.set(nx, p.y + v.y * dt, nz);
        } else if (grid.open(grid.cellAt(nx, nz)) || !grid.open(grid.cellAt(p.x, p.z))) {
          p.x = nx; p.z = nz;
        } else if (grid.open(grid.cellAt(nx, p.z))) {
          p.x = nx; v.z = 0;
        } else if (grid.open(grid.cellAt(p.x, nz))) {
          p.z = nz; v.x = 0;
        } else {
          v.set(0, 0, 0);
        }
        if (grid !== undefined) {
          const c = grid.cellAt(p.x, p.z);
          if (c >= 0) p.y = grid.ground[c]!;
        }
      }
      if (flat > 0.05) setYaw(tr.rotation, sameAtan2(v.x, v.z));
    }
  },
});

const UP = new Vector3(0, 1, 0);

/** Draws grids, paths, the newest flow field, meshes and obstacles while `navOf(world).debug` is on. */
export const navDebugSystem = defineSystem({
  name: 'nav-debug',
  stage: 'render',
  run(world) {
    const nav = navOf(world);
    const line = nav.lines;
    if (!nav.debug || line === undefined) return;
    const a = new Vector3(), b = new Vector3();
    const lift = 0.04;
    for (const grid of nav.grids.values()) {
      const h = grid.cell * 0.35;
      for (let i = 0; i < grid.size; i++) {
        if (grid.open(i)) continue;
        const x = grid.centerX(i), z = grid.centerZ(i), y = grid.ground[i]! + lift;
        const color = grid.cost[i] === 0 ? 0xc04040 : 0xe0a030;
        line(a.set(x - h, y, z - h), b.set(x + h, y, z + h), color);
        line(a.set(x - h, y, z + h), b.set(x + h, y, z - h), color);
      }
    }
    const field = nav.flows.newest;
    if (field !== undefined) {
      const g = field.grid;
      const stride = Math.max(1, Math.round(2 / g.cell));
      for (let cz = 0; cz < g.depth; cz += stride) {
        for (let cx = 0; cx < g.width; cx += stride) {
          const i = cz * g.width + cx;
          if (field.dirX[i] === 0 && field.dirZ[i] === 0) continue;
          const x = g.centerX(i), z = g.centerZ(i), y = g.ground[i]! + lift;
          const len = g.cell * stride * 0.4;
          line(a.set(x, y, z), b.set(x + field.dirX[i]! * len, y, z + field.dirZ[i]! * len), 0x4080e0);
        }
      }
    }
    for (const mesh of nav.meshes.values()) {
      const ed = mesh.edges;
      for (let k = 0; k < ed.length; k += 6) {
        line(a.set(ed[k]!, ed[k + 1]! + lift, ed[k + 2]!), b.set(ed[k + 3]!, ed[k + 4]! + lift, ed[k + 5]!), 0x40c0a0);
      }
    }
    for (const e of world.query(NavAgent, Transform)) {
      const ag = world.get(e, NavAgent)!;
      if (!ag.moving) continue;
      a.copy(world.get(e, Transform)!.position);
      a.y += lift;
      for (let k = ag.waypoint; k < ag.path.length; k++) {
        b.copy(ag.path[k]!);
        b.y += lift;
        line(a, b, 0xf0f040);
        a.copy(b);
      }
    }
    for (const e of world.query(NavObstacle, Transform)) {
      const p = world.get(e, Transform)!.position, r = world.get(e, NavObstacle)!.radius;
      for (let k = 0; k < 16; k++) {
        const t0 = (k / 16) * Math.PI * 2, t1 = ((k + 1) / 16) * Math.PI * 2;
        line(a.set(p.x + sameSin(t0) * r, p.y + lift, p.z + sameCos(t0) * r),
          b.set(p.x + sameSin(t1) * r, p.y + lift, p.z + sameCos(t1) * r), 0xe0a030);
      }
    }
  },
});

/**
 * Sends an agent to another entity's place (`to`) or to a point (`at`). With `prefab`, sends every agent made from that
 * prefab instead of `entity`, which is how a level orders a whole crowd.
 */
export const NavGoalAction = defineAction('nav-goal', {
  entity: t.entity(),
  prefab: t.ref('prefab'),
  to: t.entity(),
  at: t.maybe(t.vec3()),
}, (world, data, context) => {
  const at = data['at'] as Vector3 | null;
  const to = (data['to'] as string) === '' ? 0 : context.entity(data['to'] as string);
  const goal = at ?? (to !== 0 ? world.get(to, Transform)?.position.clone() : undefined);
  if (goal === undefined) return;
  const prefab = data['prefab'] as string;
  if (prefab !== '') {
    for (const e of world.query(NavAgent, Origin)) if (world.get(e, Origin)!.prefab === prefab) setGoal(world, e, goal);
    return;
  }
  const e = (data['entity'] as string) === '' ? 0 : context.entity(data['entity'] as string);
  if (e !== 0 && world.has(e, NavAgent)) setGoal(world, e, goal);
}, { args: ['entity'] });

/** The nav kinds, components and events with no Recast, for content configs. `navPlugin()` is the whole module. */
export const navContent: Plugin = {
  name: 'nav',
  components: NAV_COMPONENTS,
  kinds: NAV_KINDS,
  events: NAV_EVENTS,
  actions: [NavGoalAction],
};

/** The part of the render host the client half uses. Structural, so nav names no render type. */
export interface NavHost {
  readonly world: World;
  readonly debug: { line(a: Vector3, b: Vector3, color?: number): void };
}

export interface NavPlugin extends Plugin {
  /** The client half: gives the debug drawing the render host's lines. */
  client(engine: NavHost): { dispose(): void };
}

function setupNav(sim: Sim, recast: boolean): void {
  const nav = new NavState();
  nav.recast = recast;
  nav.ctx = {
    hasShape: sim.registry.components.includes(Shape),
    hasTerrain: sim.registry.resources.includes(Grounds),
  };
  nav.hasBody = sim.registry.components.includes(CharacterBody);
  if (sim.registry.resources.includes(ContentRef)) {
    const content = sim.world.resource(ContentRef).content;
    if (content !== undefined && content.has(NavSettingsKind, 'default')) {
      const s = content.get(NavSettingsKind, 'default');
      nav.plansPerTick = s.plansPerTick;
      nav.flows.limit = s.flowFields;
    }
  }
  sim.world.resource(NavRef).nav = nav;
  sim.world.onRemove(NavGridArea, () => { nav.dirty = true; });
  sim.world.onRemove(NavMeshArea, () => { nav.dirty = true; });
}

/** Loads Recast and returns the nav plugin. One plugin serves any number of sims. */
export async function navPlugin(): Promise<NavPlugin> {
  await loadRecast();
  return {
    ...navContent,
    resources: [NavRef, NavVersions],
    systems: [navBakeSystem, navObstacleSystem, navPlanSystem, navFollowSystem, navMoveSystem, navDebugSystem],
    setup(sim) {
      setupNav(sim, true);
    },
    restored(sim) {
      const nav = navOf(sim.world);
      nav.flows.clear();
      const versions = sim.world.resource(NavVersions).grids.map((r) => ({ ...r }));
      nav.dirty = true;
      if (!nav.bakedNow(sim.world)) return;
      nav.bake(sim.world);
      sim.world.resource(NavVersions).grids = versions;
      // The obstacles as they stood, and each grid's version as saved, so no agent sees a change that did not happen.
      coverObstacles(sim.world, nav, false);
      for (const row of versions) {
        const grid = nav.grids.get(row.area);
        if (grid !== undefined) grid.version = row.version;
      }
    },
    client(engine) {
      const nav = navOf(engine.world);
      nav.lines = (a, b, color) => engine.debug.line(a, b, color);
      return { dispose() { nav.lines = undefined; nav.dispose(); } };
    },
  };
}
