// Replay bundles: the reproduction bundle of docs/PLAN.md section 9.1 (docs/design/E15-save-load-replay.md section
// 3.2). A bundle holds a start snapshot, the commands delivered after it, and hashes along the way, so a run made in
// the browser can be played again anywhere with the same content and checked tick for tick.

import { type CommandRecord } from './commands.ts';
import { type Sim } from './sim.ts';
import { type Snapshot } from './snapshot.ts';
import { ENGINE_VERSION } from './version.ts';

export const REPLAY_KIND = 'display-engine-replay';
export const REPLAY_FORMAT = 1;

export interface ReplayBundle {
  kind: typeof REPLAY_KIND;
  format: number;
  engine: string;
  /** The game's id, such as `crypt`: which headless game plays it. */
  game: string;
  seed: number;
  tickRate: number;
  /** The content hash. A bundle plays only with the same content. */
  content: string;
  /** Anything the person who made it wants to say, such as what went wrong. */
  note: string;
  start: Snapshot;
  /** Commands delivered after `start.tick`, as `sim.recording()` lists them. */
  commands: CommandRecord[];
  /** `[tick, hash]` along the way, in tick order. */
  checkpoints: [number, string][];
  end: { tick: number; hash: string };
}

export interface ReplayResult {
  tick: number;
  hash: string;
  /** True when the end hash and every checkpoint matched. */
  matches: boolean;
  /** The first checkpoint tick whose hash differed, or the end tick when only the end differed; null when all matched. */
  firstMismatch: number | null;
}

/**
 * Keeps the start of the current recording. `mark` starts again from the present: the engine calls it whenever a page
 * loads a level or a save, because those happen between ticks and no command records them.
 */
export class Recorder {
  readonly #sim: Sim;
  readonly #every: number;
  #start: Snapshot | undefined;
  #from = 0;
  #checkpoints: [number, string][] = [];
  #next = 0;

  /** `every`: ticks between checkpoints, 0 for none. */
  constructor(sim: Sim, options: { every?: number } = {}) {
    this.#sim = sim;
    this.#every = Math.max(0, Math.floor(options.every ?? 0));
  }

  /** The tick the recording starts at, or -1 before the first mark. */
  get startTick(): number {
    return this.#start?.tick ?? -1;
  }

  /** Commands recorded since the mark. */
  get commandCount(): number {
    return this.#start === undefined ? 0 : this.#sim.recording().length - this.#from;
  }

  /** Starts the recording again from now. Only between ticks. */
  mark(): void {
    this.#start = this.#sim.snapshot();
    this.#from = this.#sim.recording().length;
    this.#checkpoints = [];
    this.#next = this.#start.tick + this.#every;
  }

  /** Between ticks: adds a checkpoint once `every` ticks have passed since the last. Cheap when none is due. */
  afterTicks(): void {
    if (this.#start === undefined || this.#every === 0) return;
    const tick = this.#sim.world.tick;
    if (tick < this.#next) return;
    this.#checkpoints.push([tick, this.#sim.hash()]);
    this.#next = tick + this.#every;
  }

  /** The bundle from the mark to now. Only between ticks. Throws before the first mark. */
  bundle(game: string, note = ''): ReplayBundle {
    if (this.#start === undefined) throw new Error('no recording yet: nothing has called recorder.mark()');
    const sim = this.#sim;
    const commands = sim.recording().slice(this.#from).filter(([tick]) => tick >= this.#start!.tick);
    return {
      kind: REPLAY_KIND,
      format: REPLAY_FORMAT,
      engine: ENGINE_VERSION,
      game,
      seed: sim.world.seed,
      tickRate: sim.tickRate,
      content: this.#start.content,
      note,
      start: this.#start,
      commands: commands.map((c) => [...c] as CommandRecord),
      checkpoints: this.#checkpoints.filter(([tick]) => tick <= sim.world.tick),
      end: { tick: sim.world.tick, hash: sim.hash() },
    };
  }
}

/** Checks that `json` is a replay bundle this build reads. */
export function readBundle(json: unknown): ReplayBundle {
  if (json === null || typeof json !== 'object' || (json as { kind?: unknown }).kind !== REPLAY_KIND) {
    throw new Error('this is not a replay bundle');
  }
  const bundle = json as ReplayBundle;
  if (bundle.format !== REPLAY_FORMAT) throw new Error(`replay bundle format ${String(bundle.format)}; this build reads ${REPLAY_FORMAT}`);
  return bundle;
}

/** Restores a bundle's start into `sim` and queues its commands. Throws when the seed, tick rate or content differ. */
export function startBundle(sim: Sim, bundle: ReplayBundle): void {
  if (bundle.seed !== sim.world.seed) throw new Error(`the replay was made with seed ${bundle.seed}, this sim has ${sim.world.seed}`);
  if (bundle.tickRate !== sim.tickRate) {
    throw new Error(`the replay runs at ${bundle.tickRate} ticks a second, this sim at ${sim.tickRate}`);
  }
  sim.restore(bundle.start);
  sim.replay(bundle.commands);
}

/** Compares the sim with the bundle at its present tick: true, false, or undefined when no hash is kept for it. */
export function checkBundle(sim: Sim, bundle: ReplayBundle): boolean | undefined {
  const tick = sim.world.tick;
  const expected = tick === bundle.end.tick ? bundle.end.hash : bundle.checkpoints.find(([t]) => t === tick)?.[1];
  return expected === undefined ? undefined : sim.hash() === expected;
}

/** Plays a bundle in `sim` to its end at full speed and compares every checkpoint and the end. */
export function playBundle(sim: Sim, bundle: ReplayBundle, options: { onTick?(tick: number): void } = {}): ReplayResult {
  startBundle(sim, bundle);
  let firstMismatch: number | null = null;
  const runTo = (tick: number): void => {
    while (sim.world.tick < tick) {
      sim.tick();
      options.onTick?.(sim.world.tick);
    }
  };
  for (const [tick, hash] of bundle.checkpoints) {
    if (tick > bundle.end.tick) break;
    runTo(tick);
    if (firstMismatch === null && sim.hash() !== hash) firstMismatch = tick;
  }
  runTo(bundle.end.tick);
  const hash = sim.hash();
  if (firstMismatch === null && hash !== bundle.end.hash) firstMismatch = bundle.end.tick;
  return { tick: sim.world.tick, hash, matches: firstMismatch === null, firstMismatch };
}

/**
 * A game without a page, as each game example's `src/headless.ts` exports it (`HEADLESS`): what the session tool and
 * the replay checks build sims from.
 */
export interface HeadlessGame {
  /** The example folder's name, written into saves and bundles. */
  readonly id: string;
  /** The game seed the page uses. */
  readonly seed: number;
  /** A sim with the page's simulation plugins and no level loaded. */
  create(): Promise<Sim>;
}
