// Low-poly shapes and merged forms in Node (docs/design/E32-low-poly-shapes.md section 5).

import { describe, expect, it } from 'vitest';
import { Vector3, type BufferGeometry, type MeshLambertMaterial } from 'three';
import { AssetStore } from '../assets/index.ts';
import { compileContent } from '../content/index.ts';
import { compileOrThrow } from '../content/fixtures.ts';
import { ShapeFormKind, scenePlugin } from '../scene/index.ts';
import { buildForm, buildGeometry, geometryKey, greyboxLoaders, shapeView } from './greybox.ts';

const FORMS = `
shape-form "tree" {
    size 2 4 2
    part "cylinder" color="#6a4a2a" detail=5 {
        size 0.4 1 0.4
    }
    part "cone" detail=6 {
        at 0 1 0
        size 2 3 2
    }
}
shape-form "leaning" {
    part "box" {
        at 0 1 0
        turn 0 0 90
        size 1 2 1
    }
}
`;
const content = compileOrThrow({ 'game.kdl': 'game title="Forms"', 'forms.kdl': FORMS }, [scenePlugin]);

const triangles = (g: BufferGeometry): number => (g.index ?? g.getAttribute('position')).count / 3;
const box = (g: BufferGeometry): number[] => {
  g.computeBoundingBox();
  return [...g.boundingBox!.min.toArray(), ...g.boundingBox!.max.toArray()];
};
const expectBox = (g: BufferGeometry, want: number[]): void => {
  box(g).forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 5));
};
const keysOf = (shape: object): string[] => [...shapeView.assetsOf!({ Shape: shape }, content)];

describe('low-poly shapes', () => {
  it('cut a round kind into the sides asked for, within limits, and leave it as it was at 0', () => {
    const count = (kind: 'sphere' | 'cylinder' | 'cone' | 'capsule', detail?: number): number =>
      triangles(buildGeometry(kind, 1, 2, 1, undefined, detail));
    expect([count('sphere'), count('capsule'), count('cylinder'), count('cone')])
      .toEqual([count('sphere', 16), count('capsule', 12), count('cylinder', 16), count('cone', 16)]);
    // Six sides of two triangles and two caps of six.
    expect(count('cylinder', 6)).toBe(24);
    expect(count('sphere', 6)).toBeLessThan(count('sphere') / 4);
    expect(count('capsule', 5)).toBeLessThan(count('capsule') / 4);
    expect(count('cylinder', 1)).toBe(count('cylinder', 3));
    expect(count('cylinder', 1000)).toBe(count('cylinder', 64));
  });

  it('make an icosahedron that fills its size and stands on the ground', () => {
    for (const detail of [0, 1, 2]) {
      const g = buildGeometry('icosahedron', 2, 1, 3, undefined, detail);
      expect(triangles(g)).toBe(20 * (detail + 1) ** 2);
      expectBox(g, [-1, 0, -1.5, 1, 1, 1.5]);
    }
    expect(triangles(buildGeometry('icosahedron', 1, 1, 1, undefined, 99))).toBe(720);
  });

  it('keep the old asset keys for shapes that use none of this', () => {
    expect(geometryKey('sphere', 1, 1, 1)).toBe('geometry:sphere:1,1,1');
    expect(geometryKey('box', 1, 1, 1, 0.5)).toBe('geometry:box:1,1,1:0.5');
    expect(keysOf({ kind: 'sphere', color: 0xff0000 })).toEqual(['geometry:sphere:1,1,1', 'material:#ff0000']);
  });

  it('share by detail and shading, and shade flat unless told otherwise', async () => {
    const store = new AssetStore({ loaders: greyboxLoaders(content) });
    const [geometry, material] = keysOf({ kind: 'sphere', detail: 6, shading: 'smooth' });
    expect(keysOf({ kind: 'sphere', detail: 7 })[0]).not.toBe(geometry);
    const g = store.acquire<BufferGeometry>(geometry!);
    const smooth = store.acquire<MeshLambertMaterial>(material!);
    const flat = store.acquire<MeshLambertMaterial>(keysOf({ kind: 'sphere' })[1]!);
    expect(triangles(await g.ready)).toBe(triangles(buildGeometry('sphere', 1, 1, 1, undefined, 6)));
    expect((await smooth.ready).flatShading).toBe(false);
    expect((await flat.ready).flatShading).toBe(true);
    for (const h of [g, smooth, flat]) store.release(h);
    expect(store.stats().live).toBe(0);
  });
});

describe('shape forms', () => {
  it('merge the parts, each in its own colour or the shape\'s, stretched to the shape\'s size', () => {
    const g = buildForm(content.get(ShapeFormKind, 'tree'), new Vector3(4, 8, 4), 0x00ff00);
    expect(triangles(g)).toBe(5 * 4 + 6 * 3 - 6);
    box(g);
    expect(g.boundingBox!.min.y).toBeCloseTo(0);
    expect(g.boundingBox!.max.y).toBeCloseTo(8);
    const color = g.getAttribute('color');
    expect([color.getX(color.count - 1), color.getY(color.count - 1), color.getZ(color.count - 1)]).toEqual([0, 1, 0]);
    expect(color.getX(0)).toBeGreaterThan(color.getY(0));
  });

  it('turn a part about its base', () => {
    expectBox(buildForm(content.get(ShapeFormKind, 'leaning'), new Vector3(1, 1, 1), 0), [-2, 0.5, -0.5, 0, 1.5, 0.5]);
  });

  it('load through the store under a key that changes with the size, the colour and the content', async () => {
    const [geometry, material] = keysOf({ kind: 'cone', form: 'tree', size: [2, 4, 2] });
    expect(material).toBe('material:parts');
    expect(keysOf({ kind: 'cone', form: 'tree', size: [2, 5, 2] })[0]).not.toBe(geometry);
    expect(keysOf({ kind: 'cone', form: 'tree', size: [2, 4, 2], color: 0x123456 })[0]).not.toBe(geometry);
    expect(geometry).toContain(content.hash);
    const store = new AssetStore({ loaders: greyboxLoaders(content) });
    const g = store.acquire<BufferGeometry>(geometry!), m = store.acquire<MeshLambertMaterial>(material!);
    let freed = 0;
    (await g.ready).addEventListener('dispose', () => { freed += 1; });
    expect((await m.ready).vertexColors).toBe(true);
    store.release(g);
    store.release(m);
    expect(freed).toBe(1);
  });

  it('are checked with the content: no parts, no size, and a shape that names no form', () => {
    const messages = compileContent([{ name: 'game', files: [{ path: 'bad.kdl', text: `
game title="Bad"
shape-form "empty"
shape-form "nothing-high" {
    size 1 0 1
    part "box"
}
prefab "lost" {
    shape "box" form="nope"
}
` }] }], [scenePlugin]).errors.map((e) => e.message).join('\n');
    expect(messages).toContain('at least one part');
    expect(messages).toContain('size must be above 0');
    expect(messages).toContain('nope');
  });

  it('draw the kind when the form is gone', () => {
    expect(keysOf({ kind: 'cone', form: 'nope' })).toEqual(['geometry:cone:1,1,1', 'material:#a0a0a0']);
  });
});
