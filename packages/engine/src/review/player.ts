// Playing one thing at a time on the listening page (docs/design/E20-listening-page.md section 4).

import { rms } from '../audio/synth.ts';

/** Something that plays. */
export interface Playing {
  /** Seconds into its samples. */
  at(): number;
  stop(): void;
}

export class Player {
  #ctx: AudioContext | undefined;
  #meter: AnalyserNode | undefined;
  #playing: Playing | undefined;
  #onStop: (() => void) | undefined;

  /** The page's audio context. Made at the first use, which is a click: browsers hold sound until one. */
  get #context(): { ctx: AudioContext; out: AnalyserNode } {
    if (this.#ctx === undefined || this.#meter === undefined) {
      this.#ctx = new AudioContext();
      this.#meter = this.#ctx.createAnalyser();
      this.#meter.connect(this.#ctx.destination);
    }
    return { ctx: this.#ctx, out: this.#meter };
  }

  /** Stops what plays and starts something else. `onStop` is called once, when it is stopped or `ended` is called. */
  play(start: (ctx: AudioContext, out: AudioNode, ended: () => void) => Playing, onStop: () => void): void {
    this.stop();
    const { ctx, out } = this.#context;
    void ctx.resume();
    const playing = start(ctx, out, () => { if (this.#playing === playing) this.stop(); });
    this.#playing = playing;
    this.#onStop = onStop;
  }

  stop(): void {
    const playing = this.#playing;
    const onStop = this.#onStop;
    this.#playing = undefined;
    this.#onStop = undefined;
    playing?.stop();
    onStop?.();
  }

  get playing(): Playing | undefined { return this.#playing; }

  /** How loud the output is now, from 0 to 1. */
  level(): number {
    if (this.#meter === undefined) return 0;
    const samples = new Float32Array(this.#meter.fftSize);
    this.#meter.getFloatTimeDomainData(samples);
    return rms(samples);
  }
}
