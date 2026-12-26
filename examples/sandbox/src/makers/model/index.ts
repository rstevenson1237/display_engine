// A training dummy: a sack on a post that sways, and rocks back when it is hit. The model contract's example.

import { BufferGeometry, CylinderGeometry, IcosahedronGeometry, Vector3 } from 'three';
import { defineKind, sameCos, sameSin, t, type DataOf } from 'display-engine/core';
import { defineModelMaker, type Clip, type MadeModel, type ModelMakers, type ModelPart } from 'display-engine/contracts/model';
import { shades, themeColor, type Look } from 'display-engine/theme';

const DummyKind = defineKind('dummy', {
  sack: themeColor('text'),
  wood: themeColor('muted'),
  band: themeColor('accent'),
  /** Metres. */
  height: t.num(1.7),
  /** How wide the sack is, as a share of its height. */
  girth: t.num(0.62),
}, { check: (d) => (d.height > 0 && d.girth > 0 ? [] : ['height and girth must be above 0']) });

/** A three.js shape as a part, with a colour for each corner by its height in the shape, 0 at the foot and 1 at the top. */
function part(shape: BufferGeometry, bone: string, colorAt: (up: number) => number): ModelPart {
  const flat = shape.index === null ? shape : shape.toNonIndexed();
  const positions = Array.from(flat.getAttribute('position').array);
  const ys = positions.filter((_, i) => i % 3 === 1);
  const low = Math.min(...ys), tall = Math.max(...ys) - low;
  // One colour for each triangle, from its middle.
  const color = ys.map((_, v) => {
    const first = v - (v % 3);
    return colorAt(((ys[first]! + ys[first + 1]! + ys[first + 2]!) / 3 - low) / tall);
  });
  return { positions, triangles: ys.map((_, i) => i), color, bone };
}

/** A turn about one axis, as a quaternion. */
const turn = (axis: 'x' | 'z', angle: number): number[] => [axis === 'x' ? sameSin(angle / 2) : 0, 0, axis === 'z' ? sameSin(angle / 2) : 0, sameCos(angle / 2)];

/** A clip that rocks the body: at each time, by an angle. */
const rocking = (loop: boolean, axis: 'x' | 'z', keys: [time: number, angle: number][]): Clip => ({
  duration: keys.at(-1)![0], loop, tracks: [{ bone: 'body', what: 'turn', times: keys.map(([time]) => time), values: keys.flatMap(([, angle]) => turn(axis, angle)) }],
});

function makeDummy(d: Readonly<DataOf<typeof DummyKind.schema>>, look: Look): MadeModel {
  const h = d.height, sack = shades(look, d.sack), wood = shades(look, d.wood), band = shades(look, d.band);
  const lit = (from: readonly number[]) => (up: number): number => from[up < 0.25 ? 1 : up < 0.7 ? 2 : 3]!;
  const ball = (wide: number, tall: number, at: Vector3): BufferGeometry => new IcosahedronGeometry(0.5, 1).scale(wide, tall, wide).translate(at.x, at.y, at.z);
  const chest = h * 0.55, wide = h * 0.42 * d.girth * 1.6;
  return {
    bones: [{ name: 'post', at: [0, 0, 0] }, { name: 'body', parent: 'post', at: [0, h * 0.3, 0] }],
    parts: [
      part(new CylinderGeometry(h * 0.17, h * 0.2, h * 0.05, 8).translate(0, h * 0.025, 0), 'post', () => wood[1]),
      part(new CylinderGeometry(h * 0.03, h * 0.04, h * 0.32, 6).translate(0, h * 0.2, 0), 'post', lit(wood)),
      part(ball(wide, h * 0.44, new Vector3(0, chest, 0)), 'body', lit(sack)),
      part(new CylinderGeometry(wide * 0.5, wide * 0.5, h * 0.05, 10).translate(0, chest, 0), 'body', () => band[2]),
      part(new CylinderGeometry(h * 0.028, h * 0.028, h * 0.62, 6).rotateZ(Math.PI / 2).translate(0, h * 0.68, 0), 'body', lit(wood)),
      part(ball(h * 0.22, h * 0.25, new Vector3(0, h * 0.875, 0)), 'body', lit(sack)),
      // A patch on the front of the head shows which way it faces.
      part(new CylinderGeometry(h * 0.05, h * 0.05, h * 0.02, 6).rotateX(Math.PI / 2).translate(0, h * 0.88, h * 0.105), 'body', () => band[3]),
    ],
    clips: {
      idle: rocking(true, 'z', [[0, 0], [0.6, 0.025], [1.8, -0.025], [2.4, 0]]),
      hurt: rocking(false, 'x', [[0, 0], [0.08, -0.32], [0.22, 0.14], [0.34, -0.05], [0.45, 0]]),
    },
    sockets: { head: { bone: 'body', at: [0, h, 0] } },
  };
}

export const models: ModelMakers = [defineModelMaker({ kind: DummyKind, version: 1, make: makeDummy })];
