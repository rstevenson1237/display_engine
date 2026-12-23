// Playing a tune (docs/design/E19-generated-sound.md decision 5): one source holds every layer as a channel of its own, so
// the layers cannot drift apart, and an intensity only moves their loudness. The tune is never restarted.

/** What the player needs of a tune's layer: its name, the intensity it joins at (empty: always) and its side. */
export interface TuneLayer { id: string; from: string; pan: number }

/**
 * Which layers play at an intensity: those with no `from`, and those whose `from` has a level at or below the current one.
 * With no intensity at all, only layers with no `from` play.
 */
export function layersAt(layers: readonly TuneLayer[], intensity: string | null, levelOf: (id: string) => number): boolean[] {
  const now = intensity === null ? -Infinity : levelOf(intensity);
  return layers.map((l) => l.from === '' || levelOf(l.from) <= now);
}

export interface TunePlayer {
  readonly source: AudioBufferSourceNode;
  /** The whole tune's gain, for its volume and for fading in and out. */
  readonly gain: GainNode;
  /** Fades each layer in or out over `seconds`. */
  set(on: readonly boolean[], seconds: number): void;
  /** Seconds into the loop. */
  at(): number;
  /** Each layer's gain now, by id. */
  levels(): Record<string, number>;
  disconnect(): void;
}

/** Moves a gain to a value in a straight line, from wherever it is now. */
function ramp(gain: AudioParam, value: number, now: number, seconds: number): void {
  const from = gain.value;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(from, now);
  gain.linearRampToValueAtTime(value, now + Math.max(0.01, seconds));
}

/** Starts a tune into `out` with its layers `on` or off. `buffer` has one channel for each layer. The gain starts at 0. */
export function startTune(ctx: AudioContext, buffer: AudioBuffer, layers: readonly TuneLayer[], on: readonly boolean[],
  loop: boolean, out: AudioNode): TunePlayer {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = loop;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const splitter = ctx.createChannelSplitter(layers.length);
  source.connect(splitter);
  const parts = layers.map((layer, i) => {
    const level = ctx.createGain();
    level.gain.value = on[i] ? 1 : 0;
    const side = ctx.createStereoPanner();
    side.pan.value = layer.pan;
    splitter.connect(level, i).connect(side).connect(gain);
    return { level, side };
  });
  gain.connect(out);
  const started = ctx.currentTime;
  source.start(started);
  return {
    source,
    gain,
    set(next, seconds) {
      const now = ctx.currentTime;
      parts.forEach((p, i) => ramp(p.level.gain, next[i] ? 1 : 0, now, seconds));
    },
    at() {
      const t = Math.max(0, ctx.currentTime - started);
      return loop ? t % buffer.duration : Math.min(t, buffer.duration);
    },
    levels: () => Object.fromEntries(layers.map((l, i) => [l.id, parts[i]!.level.gain.value])),
    disconnect() {
      source.disconnect();
      splitter.disconnect();
      for (const p of parts) { p.level.disconnect(); p.side.disconnect(); }
      gain.disconnect();
    },
  };
}
