// Shader particles (docs/design/E16-effects-and-performance.md section 1.3). A field is one `Points` object per
// `particles` record with a ring buffer of `max` particles. A burst writes each particle's start, velocity and birth
// once; the vertex shader places it from the time uniform, so a field costs one draw call however many are alive.

import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, NormalBlending, Points, ShaderMaterial,
  Vector3, type Quaternion,
} from 'three';
import { type DataOf } from '../core/index.ts';
import { type ParticlesKind } from './sim/index.ts';

export type ParticlesData = DataOf<typeof ParticlesKind.schema>;

const VERTEX = /* glsl */ `
attribute vec3 velocity;
attribute float birth;
attribute float life;
uniform float time;
uniform float gravity;
uniform float size;
uniform float sizeEnd;
uniform float viewport;
varying float vT;
void main() {
  float age = time - birth;
  float t = age / life;
  if (life <= 0.0 || t < 0.0 || t > 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vT = 1.0;
    return;
  }
  vec3 p = position + velocity * age + vec3(0.0, 0.5 * gravity * age * age, 0.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float perspective = projectionMatrix[2][3] == -1.0 ? 1.0 / max(-mv.z, 0.001) : 1.0;
  gl_PointSize = max(1.0, mix(size, sizeEnd, t) * projectionMatrix[1][1] * viewport * 0.5 * perspective);
  vT = t;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 color;
uniform vec3 colorEnd;
uniform float opacity;
varying float vT;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float a = (1.0 - d * d) * opacity * (1.0 - vT);
  gl_FragColor = vec4(mix(color, colorEnd, vT), a);
  #include <colorspace_fragment>
}`;

/** A small, fixed random stream: effects are not game state, but checks should draw the same burst every time. */
class Stream {
  #s: number;
  constructor(seed: number) {
    this.#s = seed >>> 0;
  }
  next(): number {
    let t = (this.#s = (this.#s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

const axis = new Vector3();
const side = new Vector3();
const up = new Vector3();
const dir = new Vector3();

/** One `particles` record's live particles. */
export class ParticleField {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  readonly id: string;
  readonly #data: ParticlesData;
  readonly #capacity: number;
  readonly #start: Float32Array;
  readonly #velocity: Float32Array;
  readonly #birth: Float32Array;
  readonly #life: Float32Array;
  #next = 0;
  #random: Stream;
  /** The time the last particle dies, in the field's clock. */
  #until = -1;

  constructor(id: string, data: ParticlesData, seed = 1) {
    this.id = id;
    this.#data = data;
    this.#capacity = Math.max(1, data.max);
    this.#random = new Stream(seed);
    const n = this.#capacity;
    this.#start = new Float32Array(n * 3);
    this.#velocity = new Float32Array(n * 3);
    this.#birth = new Float32Array(n).fill(-1e9);
    this.#life = new Float32Array(n);
    const g = new BufferGeometry();
    const attr = (array: Float32Array, size: number): BufferAttribute =>
      new BufferAttribute(array, size).setUsage(DynamicDrawUsage);
    g.setAttribute('position', attr(this.#start, 3));
    g.setAttribute('velocity', attr(this.#velocity, 3));
    g.setAttribute('birth', attr(this.#birth, 1));
    g.setAttribute('life', attr(this.#life, 1));
    const material = new ShaderMaterial({
      uniforms: {
        time: { value: 0 },
        gravity: { value: data.gravity },
        size: { value: data.size },
        sizeEnd: { value: data.sizeEnd },
        viewport: { value: 600 },
        color: { value: new Color(data.color) },
        colorEnd: { value: new Color(data.colorEnd) },
        opacity: { value: data.opacity },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: data.blend === 'add' ? AdditiveBlending : NormalBlending,
      fog: false,
    });
    this.points = new Points(g, material);
    this.points.name = `particles ${id}`;
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  /** Particles that may still be alive at `time`. */
  live(time: number): boolean {
    return time <= this.#until;
  }

  /**
   * Sends a burst of the record's `count` from `at`, along the record's direction turned by `rotation`, born at
   * `time`. `count` overrides the record's.
   */
  burst(time: number, at: Vector3, rotation: Quaternion | undefined, count = this.#data.count): void {
    const d = this.#data;
    axis.copy(d.direction);
    if (axis.lengthSq() === 0) axis.set(0, 1, 0);
    axis.normalize();
    if (rotation !== undefined) axis.applyQuaternion(rotation);
    side.set(Math.abs(axis.y) < 0.99 ? 0 : 1, Math.abs(axis.y) < 0.99 ? 1 : 0, 0).cross(axis).normalize();
    up.crossVectors(axis, side);
    const cosMax = Math.cos(Math.min(Math.PI, Math.max(0, d.spread)));
    const r = this.#random;
    const first = this.#next;
    const n = Math.min(count, this.#capacity);
    for (let k = 0; k < n; k++) {
      const i = this.#next;
      this.#next = (this.#next + 1) % this.#capacity;
      const cos = 1 - r.next() * (1 - cosMax);
      const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
      const phi = r.next() * Math.PI * 2;
      dir.copy(axis).multiplyScalar(cos)
        .addScaledVector(side, Math.cos(phi) * sin).addScaledVector(up, Math.sin(phi) * sin);
      const speed = d.speed * (1 + (r.next() * 2 - 1) * d.speedSpread);
      const ball = d.radius * Math.cbrt(r.next());
      this.#start[i * 3] = at.x + dir.x * ball;
      this.#start[i * 3 + 1] = at.y + dir.y * ball;
      this.#start[i * 3 + 2] = at.z + dir.z * ball;
      this.#velocity[i * 3] = dir.x * speed;
      this.#velocity[i * 3 + 1] = dir.y * speed;
      this.#velocity[i * 3 + 2] = dir.z * speed;
      this.#birth[i] = time;
      const life = d.life * (1 + (r.next() * 2 - 1) * d.lifeSpread);
      this.#life[i] = life;
      this.#until = Math.max(this.#until, time + life);
    }
    const g = this.points.geometry;
    for (const [name, size] of [['position', 3], ['velocity', 3], ['birth', 1], ['life', 1]] as const) {
      const a = g.getAttribute(name) as BufferAttribute;
      a.clearUpdateRanges();
      if (first + n <= this.#capacity) a.addUpdateRange(first * size, n * size);
      else a.addUpdateRange(0, this.#capacity * size);
      a.needsUpdate = true;
    }
  }

  /** Sets the clock and the drawing buffer's height in pixels, before the frame is drawn. */
  frame(time: number, viewport: number): void {
    const u = this.points.material.uniforms;
    u['time']!.value = time;
    u['viewport']!.value = viewport;
    this.points.visible = this.live(time);
  }

  /** Particles alive at `time`. */
  count(time: number): number {
    let n = 0;
    for (let i = 0; i < this.#capacity; i++) {
      const age = time - this.#birth[i]!;
      if (age >= 0 && age <= this.#life[i]!) n++;
    }
    return n;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
