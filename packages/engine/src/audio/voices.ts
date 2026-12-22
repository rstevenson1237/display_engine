// Voice limits and variation (docs/design/E9-audio.md section 2.1): which voices stop when a cue starts, and how much
// each play's pitch and volume change. Pure, so Node tests cover them; the plugin owns the Web Audio side.

/** A voice that is playing: its cue, when it started (a counter) and whatever the player needs to stop it. */
export interface Voice<H> {
  readonly cue: string;
  readonly order: number;
  readonly handle: H;
}

/** The voices playing now, oldest first. */
export class VoicePool<H> {
  #order = 0;
  #voices: Voice<H>[] = [];

  get count(): number { return this.#voices.length; }
  get voices(): readonly Voice<H>[] { return this.#voices; }

  /**
   * Starts a voice of `cue`. Returns the voices to stop first: the oldest of the same cue past `perCue`, then the
   * oldest of all past `total`. A limit below 1 is taken as 1.
   */
  start(cue: string, handle: H, perCue: number, total: number): Voice<H>[] {
    const stopped: Voice<H>[] = [];
    const same = this.#voices.filter((v) => v.cue === cue);
    for (let i = 0; i <= same.length - Math.max(1, perCue); i++) stopped.push(same[i]!);
    let left = this.#voices.filter((v) => !stopped.includes(v));
    while (left.length >= Math.max(1, total)) {
      stopped.push(left[0]!);
      left = left.slice(1);
    }
    const voice: Voice<H> = { cue, order: ++this.#order, handle };
    this.#voices = [...left, voice];
    return stopped;
  }

  /** Forgets a voice that ended by itself. */
  end(handle: H): void {
    this.#voices = this.#voices.filter((v) => v.handle !== handle);
  }

  clear(): void { this.#voices = []; }
}

/** One play's playback rate and gain, from fractions `pitch` and `volume` and a random number source. */
export function variation(random: () => number, pitch: number, volume: number): { rate: number; gain: number } {
  const p = Math.max(0, pitch), v = Math.min(1, Math.max(0, volume));
  return { rate: 1 + (random() * 2 - 1) * p, gain: 1 - random() * v };
}

/** A looping source in earshot. `playing` says whether it holds a voice now. */
export interface LoopCandidate {
  readonly key: string;
  readonly cue: string;
  /** Metres from the listener; 0 for a sound with no position. */
  readonly distance: number;
  readonly playing: boolean;
}

/** How much nearer a silent source must be to take a playing one's voice, so two at one distance do not swap about. */
const KEEP = 0.9;

/**
 * Which looping sources sound (E18 design note 1.5): the nearest `perCue(cue)` of each cue, then the nearest `total` of
 * those. A limit below 1 is taken as 1.
 */
export function chooseLoops(candidates: readonly LoopCandidate[], perCue: (cue: string) => number, total: number): Set<string> {
  const near = (c: LoopCandidate): number => (c.playing ? c.distance * KEEP : c.distance);
  const chosen = new Set<string>();
  const counts = new Map<string, number>();
  for (const c of [...candidates].sort((a, b) => near(a) - near(b))) {
    if (chosen.size >= Math.max(1, total)) break;
    const n = counts.get(c.cue) ?? 0;
    if (n >= Math.max(1, perCue(c.cue))) continue;
    counts.set(c.cue, n + 1);
    chosen.add(c.key);
  }
  return chosen;
}
