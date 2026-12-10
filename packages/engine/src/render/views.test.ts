import { describe, expect, it } from 'vitest';
import { Object3D, PerspectiveCamera, Scene } from 'three';
import { createSim, defineComponent, t, Transform, type Entity } from '../core/index.ts';
import { compileContent, loadContent } from '../content/index.ts';
import { createAssetStore } from '../assets/index.ts';
import { Hidden, scenePlugin, Shape } from '../scene/index.ts';
import { ViewSet, type ViewContext, type ViewType } from './views.ts';
import { Batches } from './batch.ts';
import { Palettes } from './palette.ts';

const Glow = defineComponent('Glow', { level: t.num(1) });

function setup() {
  const content = loadContent(compileContent([], [scenePlugin]).content!);
  const sim = createSim({ content, plugins: [scenePlugin, { name: 'glow', components: [Glow] }], seed: 7 });
  const scene = new Scene();
  const live = new Set<string>();
  const updates: Entity[] = [];
  const counting = (name: string, needs: ViewType['needs']): ViewType => ({
    name,
    needs,
    create(_ctx, e) {
      live.add(`${name}:${e}`);
      return {
        object: new Object3D(),
        update: (_c, entity) => { updates.push(entity); },
        dispose: () => { live.delete(`${name}:${e}`); },
      };
    },
  });
  const ctx: ViewContext = {
    world: sim.world, content, assets: createAssetStore(), scene, warn: () => {},
    batches: new Batches(scene), palettes: new Palettes(content, () => {}),
  };
  const views = new ViewSet([counting('shape', [Shape]), counting('glow', [Glow, Shape])], ctx);
  const frame = { tick: 0, alpha: 0, dt: 1 / 60, camera: new PerspectiveCamera() };
  const sync = () => views.sync(frame, () => {});
  return { sim, scene, views, live, updates, sync };
}

describe('the view match (test 5)', () => {
  it('creates on spawn, disposes on despawn and on a removed component', () => {
    const { sim, scene, views, live, sync } = setup();
    const w = sim.world;
    const a = w.spawn(Shape, Transform);
    const b = w.spawn(Shape, Glow);
    sync();
    expect(views.count).toBe(3);
    expect(scene.children).toHaveLength(2);
    expect(views.rootOf(b)!.children).toHaveLength(2);
    w.remove(b, Glow);
    sync();
    expect(views.count).toBe(2);
    w.despawn(a);
    sync();
    expect([...live]).toEqual([`shape:${b}`]);
    expect(scene.children).toHaveLength(1);
    w.add(b, Hidden, {});
    sync();
    expect(views.rootOf(b)!.visible).toBe(false);
    views.dispose();
    expect(live.size).toBe(0);
    expect(scene.children).toHaveLength(0);
  });

  it('rebuilds views after a restore', () => {
    const { sim, views, live, sync } = setup();
    const w = sim.world;
    const keep = w.spawn(Shape);
    const saved = sim.snapshot();
    const extra = w.spawn(Shape);
    w.despawn(keep);
    sync();
    expect([...live]).toEqual([`shape:${extra}`]);
    sim.restore(saved);
    sync();
    expect([...live]).toEqual([`shape:${keep}`]);
    expect(views.count).toBe(1);
  });

  it('keeps the live count equal to the matching entities through 1,000 random spawns and despawns', () => {
    const { sim, views, live, sync } = setup();
    const w = sim.world;
    const alive: Entity[] = [];
    let seed = 12345;
    const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
    for (let i = 0; i < 1000; i++) {
      if (alive.length > 0 && rand() < 0.45) {
        w.despawn(alive.splice(Math.floor(rand() * alive.length), 1)[0]!);
      } else {
        alive.push(rand() < 0.5 ? w.spawn(Shape) : w.spawn(Shape, Glow));
      }
      if (i % 37 === 0) sync();
    }
    sync();
    const expected = w.query(Shape).entities().length + w.query(Shape, Glow).entities().length;
    expect(views.count).toBe(expected);
    expect(live.size).toBe(expected);
  });

  it('updates each view once per frame and refuses two types with one name', () => {
    const { sim, updates, sync } = setup();
    const e = sim.world.spawn(Shape);
    sync();
    sync();
    expect(updates).toEqual([e, e]);
    const ctx = { world: sim.world } as ViewContext;
    const v: ViewType = { name: 'x', needs: [Shape], create: () => ({ dispose() {} }) };
    expect(() => new ViewSet([v, v], ctx)).toThrow('two view types are named "x"');
  });
});
