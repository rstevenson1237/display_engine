// Debug lines (docs/design/E3-render-and-art.md section 5.6). Lines added during a frame are drawn in that frame only.

import { BufferAttribute, BufferGeometry, Color, LineBasicMaterial, LineSegments, type Scene, type Vector3 } from 'three';

type ColorLike = string | number;

export class DebugLines {
  readonly object: LineSegments<BufferGeometry, LineBasicMaterial>;
  #positions = new Float32Array(0);
  #colors = new Float32Array(0);
  #count = 0;
  readonly #color = new Color();

  constructor(scene: Scene) {
    this.object = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ vertexColors: true, fog: false }));
    this.object.name = 'debug lines';
    this.object.frustumCulled = false;
    this.object.renderOrder = 999;
    this.object.material.depthTest = false;
    scene.add(this.object);
  }

  /** The number of lines waiting for the next frame. */
  get count(): number {
    return this.#count;
  }

  line(a: Vector3, b: Vector3, color: ColorLike = '#ffffff'): void {
    this.#push(a.x, a.y, a.z, b.x, b.y, b.z, color);
  }

  cross(at: Vector3, size = 0.25, color: ColorLike = '#ffffff'): void {
    const s = size / 2;
    this.#push(at.x - s, at.y, at.z, at.x + s, at.y, at.z, color);
    this.#push(at.x, at.y - s, at.z, at.x, at.y + s, at.z, color);
    this.#push(at.x, at.y, at.z - s, at.x, at.y, at.z + s, color);
  }

  box(min: Vector3, max: Vector3, color: ColorLike = '#ffffff'): void {
    const xs = [min.x, max.x], ys = [min.y, max.y], zs = [min.z, max.z];
    for (const y of ys) for (const z of zs) this.#push(xs[0]!, y, z, xs[1]!, y, z, color);
    for (const x of xs) for (const z of zs) this.#push(x, ys[0]!, z, x, ys[1]!, z, color);
    for (const x of xs) for (const y of ys) this.#push(x, y, zs[0]!, x, y, zs[1]!, color);
  }

  /** Uploads this frame's lines. Called by the host just before drawing. */
  flush(): void {
    const g = this.object.geometry;
    if (g.getAttribute('position')?.array !== this.#positions) {
      g.setAttribute('position', new BufferAttribute(this.#positions, 3));
      g.setAttribute('color', new BufferAttribute(this.#colors, 3));
    } else {
      g.getAttribute('position').needsUpdate = true;
      g.getAttribute('color').needsUpdate = true;
    }
    g.setDrawRange(0, this.#count * 2);
    this.object.visible = this.#count > 0;
  }

  /** Forgets this frame's lines. Called by the host after drawing. */
  clear(): void {
    this.#count = 0;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }

  #push(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: ColorLike): void {
    if ((this.#count + 1) * 6 > this.#positions.length) {
      const grown = Math.max(64, this.#positions.length * 2);
      const p = new Float32Array(grown);
      p.set(this.#positions);
      const c = new Float32Array(grown);
      c.set(this.#colors);
      this.#positions = p;
      this.#colors = c;
    }
    const i = this.#count * 6;
    this.#positions.set([ax, ay, az, bx, by, bz], i);
    this.#color.set(color);
    this.#colors.set([this.#color.r, this.#color.g, this.#color.b, this.#color.r, this.#color.g, this.#color.b], i);
    this.#count += 1;
  }
}
