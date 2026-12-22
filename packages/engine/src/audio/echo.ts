// Echo by place (docs/design/E18-sound-playback.md decision 6): which zone the listener stands in, and the convolvers
// that make its echo, crossfading as the listener moves from one to another.

import { Matrix4, Vector3 } from 'three';
import { worldTransform, type World } from '../core/index.ts';
import { EchoZone } from './sim/index.ts';

const inverse = new Matrix4();
const local = new Vector3();

/** The echo at a point: the smallest zone that holds it, or null. A zone of size 0 0 0 is everywhere, and the largest. */
export function echoAt(world: World, point: Vector3): string | null {
  let best: string | null = null;
  let smallest = Infinity;
  for (const e of world.query(EchoZone)) {
    const zone = world.get(e, EchoZone)!;
    const { x, y, z } = zone.size;
    const everywhere = x === 0 && y === 0 && z === 0;
    const volume = everywhere ? Number.MAX_VALUE : x * y * z;
    if (volume >= smallest) continue;
    if (!everywhere) {
      local.copy(point).applyMatrix4(worldTransform(world, e, inverse).invert());
      if (Math.abs(local.x) > x / 2 || Math.abs(local.z) > z / 2 || local.y < 0 || local.y > y) continue;
    }
    smallest = volume;
    best = zone.echo;
  }
  return best;
}

interface Unit {
  id: string;
  convolver: ConvolverNode;
  wet: GainNode;
  /** Context time at which a fading unit is silent and can go. */
  until: number;
}

/** Seconds a unit rings on, unheard, before it is taken down: its fade must have ended first. */
const MARGIN = 0.05;

/** The echo now, and those fading out. `input` is what echoes; the echo comes out at `output`. */
export class EchoUnits {
  readonly #ctx: BaseAudioContext;
  readonly #input: AudioNode;
  readonly #output: AudioNode;
  #now: Unit | undefined;
  #fading: Unit[] = [];

  constructor(ctx: BaseAudioContext, input: AudioNode, output: AudioNode) {
    this.#ctx = ctx;
    this.#input = input;
    this.#output = output;
  }

  get id(): string | null { return this.#now?.id ?? null; }
  /** Convolvers alive: the one sounding and those fading out. */
  get count(): number { return this.#fading.length + (this.#now === undefined ? 0 : 1); }

  /** Crossfades to an echo over `fade` seconds, or to none. */
  set(id: string | null, fade: number, make?: () => { impulse: AudioBuffer; level: number }): void {
    if (id === this.id) return;
    const at = this.#ctx.currentTime;
    const seconds = Math.max(0.01, fade);
    if (this.#now !== undefined) {
      ramp(this.#now.wet.gain, 0, at, seconds);
      this.#now.until = at + seconds + MARGIN;
      this.#fading.push(this.#now);
      this.#now = undefined;
    }
    if (id === null || make === undefined) return;
    const { impulse, level } = make();
    const convolver = this.#ctx.createConvolver();
    convolver.buffer = impulse;
    const wet = this.#ctx.createGain();
    wet.gain.value = 0;
    ramp(wet.gain, Math.max(0, level), at, seconds);
    this.#input.connect(convolver).connect(wet).connect(this.#output);
    this.#now = { id, convolver, wet, until: Infinity };
  }

  /** Takes down the units that have faded out. */
  update(): void {
    if (this.#fading.length === 0) return;
    const at = this.#ctx.currentTime;
    this.#fading = this.#fading.filter((u) => {
      if (u.until > at) return true;
      this.#remove(u);
      return false;
    });
  }

  dispose(): void {
    for (const u of this.#fading) this.#remove(u);
    if (this.#now !== undefined) this.#remove(this.#now);
    this.#fading = [];
    this.#now = undefined;
  }

  #remove(u: Unit): void {
    this.#input.disconnect(u.convolver);
    u.convolver.disconnect();
    u.wet.disconnect();
  }
}

/** A straight ramp from the value now. */
function ramp(param: AudioParam, to: number, at: number, seconds: number): void {
  param.cancelScheduledValues(at);
  param.setValueAtTime(param.value, at);
  param.linearRampToValueAtTime(to, at + seconds);
}
