// The debug tools (docs/design/E15-save-load-replay.md section 4.4): the replay panel, which shows the recording,
// downloads it as a replay bundle, and plays a bundle back in the page, checking its hashes as it goes; and the budgets
// overlay (E16, `budgets.ts`).

import { checkBundle, readBundle, type CommandRecord, type ReplayBundle, type RestoreReport } from '../core/index.ts';
import { type ClientPart, type ClientPlugin, type Engine } from '../render/index.ts';
import { type SaveSlots, type SlotInfo } from '../save/index.ts';

export {
  budgetOverlay, budgetOf, type Budget, type BudgetOverlay, type BudgetOverlayOptions, type BudgetState,
} from './budgets.ts';

export interface ReplayPanelOptions {
  /** The game's id, written into bundles: the example folder's name, such as `crypt`. */
  game: string;
  /** Show the panel. Default: when the page address has `debug=1`. Checks can drive a hidden panel. */
  show?: boolean;
}

/** Where a playback stands. */
export interface PlaybackState {
  /** `playing` until the end tick, then `matched` or `differs`. */
  status: 'playing' | 'matched' | 'differs';
  tick: number;
  end: number;
  /** The first checkpoint (or the end) whose hash differed, or null. */
  firstMismatch: number | null;
  /** Checkpoints compared so far. */
  checked: number;
}

export interface ReplayPanelState {
  /** The tick the recording starts at, the ticks since then, and the commands. */
  recording: { from: number; ticks: number; commands: number };
  playback: PlaybackState | null;
}

export interface ReplayPanel extends ClientPlugin {
  readonly state: ReplayPanelState;
  /** The bundle from the last mark to now. */
  bundle(note?: string): ReplayBundle;
  /** Downloads the bundle as `<game>-<tick>.replay.json`. */
  download(note?: string): void;
  /** Plays a bundle in the page: restores its start, shuts out live input and queues its commands. */
  play(bundle: unknown): Promise<void>;
  /** Ends a playback and lets live input in again. The game stays where the playback left it. */
  stop(): void;
}

const STYLE = 'position:fixed;top:8px;right:8px;z-index:50;padding:8px 10px;background:rgba(10,12,16,0.85);color:#e8e8e8;'
  + 'font:12px/1.4 ui-monospace,monospace;border:1px solid #444;border-radius:4px;display:flex;flex-direction:column;gap:4px';

export function replayPanel(options: ReplayPanelOptions): ReplayPanel {
  let engine: Engine | undefined;
  let playing: { bundle: ReplayBundle; state: PlaybackState; next: number } | undefined;
  let line: HTMLElement | undefined;
  let root: HTMLElement | undefined;

  const need = (): Engine => {
    if (engine === undefined) throw new Error('replay panel: the engine has not started yet');
    return engine;
  };

  /** The ticks the playback stops at: each checkpoint, then the end. */
  const stops = (b: ReplayBundle): number[] => [...b.checkpoints.map(([t]) => t).filter((t) => t < b.end.tick), b.end.tick];

  const state = (): ReplayPanelState => {
    const e = need();
    const from = e.recorder.startTick;
    return {
      recording: { from, ticks: from < 0 ? 0 : e.world.tick - from, commands: e.recorder.commandCount },
      playback: playing === undefined ? null : { ...playing.state },
    };
  };

  const render = (): void => {
    if (line === undefined) return;
    const s = state();
    const p = s.playback;
    line.textContent = p === null
      ? `recording: ${s.recording.ticks} ticks, ${s.recording.commands} commands`
      : p.status === 'playing' ? `replay: tick ${p.tick} of ${p.end}`
        : p.status === 'matched' ? `replay matched at tick ${p.end}` : `replay differs from tick ${p.firstMismatch}`;
  };

  const button = (doc: Document, label: string, run: () => void): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.textContent = label;
    b.style.cssText = 'font:inherit;padding:2px 6px';
    b.addEventListener('click', run);
    return b;
  };

  const build = (e: Engine): void => {
    const doc = e.canvas.ownerDocument;
    root = doc.createElement('div');
    root.className = 'de-replay-panel';
    root.style.cssText = STYLE;
    line = doc.createElement('div');
    const picker = doc.createElement('input');
    picker.type = 'file';
    picker.accept = '.json,application/json';
    picker.style.display = 'none';
    picker.addEventListener('change', () => {
      const file = picker.files?.[0];
      picker.value = '';
      if (file === undefined) return;
      void file.text().then((text) => api.play(JSON.parse(text) as unknown)).catch((err: unknown) => {
        e.assets.warnOnce(`replay:${String(err)}`, `replay: ${err instanceof Error ? err.message : String(err)}`);
      });
    });
    const row = doc.createElement('div');
    row.style.cssText = 'display:flex;gap:4px';
    row.append(button(doc, 'Download replay', () => api.download()), button(doc, 'Play replay…', () => picker.click()),
      button(doc, 'Stop', () => api.stop()));
    root.append(line, row, picker);
    doc.body.appendChild(root);
  };

  const api: ReplayPanel = {
    name: 'replay-panel',
    get state() { return state(); },

    client(e: Engine): ClientPart {
      engine = e;
      const show = options.show ?? new URLSearchParams(globalThis.location?.search ?? '').get('debug') === '1';
      if (show) build(e);
      let shown = -1;
      return {
        frameEnd() {
          if (playing !== undefined && playing.state.status === 'playing') {
            const tick = e.world.tick;
            playing.state.tick = tick;
            if (tick === playing.next) {
              const same = checkBundle(e.sim, playing.bundle);
              if (same !== undefined) playing.state.checked++;
              if (same === false && playing.state.firstMismatch === null) playing.state.firstMismatch = tick;
              if (tick >= playing.bundle.end.tick) {
                playing.state.status = playing.state.firstMismatch === null ? 'matched' : 'differs';
              } else {
                playing.next = stops(playing.bundle).find((t) => t > tick)!;
                e.stopAt = playing.next;
              }
            }
          }
          // The line changes at most a few times a second of ticks.
          if (line !== undefined && Math.floor(e.world.tick / 10) !== shown) { shown = Math.floor(e.world.tick / 10); render(); }
        },
        dispose() {
          root?.remove();
          engine = undefined;
        },
      };
    },

    bundle(note = '') {
      return need().recorder.bundle(options.game, note);
    },

    download(note = '') {
      const e = need();
      const bundle = api.bundle(note);
      const doc = e.canvas.ownerDocument;
      const url = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: 'application/json' }));
      const a = doc.createElement('a');
      a.href = url;
      a.download = `${options.game}-${bundle.end.tick}.replay.json`;
      doc.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    async play(json) {
      const e = need();
      const bundle = readBundle(json);
      if (bundle.game !== options.game) throw new Error(`this replay is from "${bundle.game}", not "${options.game}"`);
      if (bundle.seed !== e.world.seed) throw new Error(`this replay was made with seed ${bundle.seed}, the page has ${e.world.seed}`);
      api.stop();
      await e.restore(bundle.start);
      e.sim.liveInput = false;
      e.sim.replay(bundle.commands);
      const first = stops(bundle)[0]!;
      playing = {
        bundle, next: first,
        state: { status: 'playing', tick: e.world.tick, end: bundle.end.tick, firstMismatch: null, checked: 0 },
      };
      e.stopAt = first;
      render();
    },

    stop() {
      const e = need();
      e.sim.liveInput = true;
      e.stopAt = null;
      playing = undefined;
      render();
    },
  };
  return api;
}

/** What browser checks need from a page with saves and replays: added to its test hook (E15 design note 5). */
export interface SaveCheckHooks {
  /** Saves to a slot now, between frames. */
  saveSlot(slot: string): SlotInfo;
  /** Loads a slot, as the menu's load button does. */
  loadSlot(slot: string): Promise<RestoreReport>;
  /** The state hash now. */
  stateHash(): string;
  /** The tick now. */
  tick(): number;
  /** How many commands the page has recorded so far. */
  recordingLength(): number;
  /** The page's recorded commands from position `index` on. */
  commandsFrom(index: number): CommandRecord[];
  /** Queues recorded commands, as a replay does. */
  queueCommands(records: CommandRecord[]): void;
  /** Lets the page's own controls send commands, or shuts them out, as a replay does. */
  liveInput(on: boolean): void;
  /** The replay bundle from the last mark to now. */
  replayBundle(note?: string): ReplayBundle;
  /** Plays a bundle in the page through the panel. */
  playReplay(bundle: unknown): Promise<void>;
  /** The panel's state. */
  replayState(): ReplayPanelState;
}

/** The hooks for a page's browser checks. Pages add them to `globalThis.__engineTest`. */
export function saveCheckHooks(engine: Engine, saves: SaveSlots, panel: ReplayPanel): SaveCheckHooks {
  return {
    saveSlot: (slot) => saves.saveGame(slot),
    loadSlot: (slot) => saves.loadGame(slot),
    stateHash: () => engine.sim.hash(),
    tick: () => engine.world.tick,
    recordingLength: () => engine.sim.recording().length,
    commandsFrom: (index) => engine.sim.recording().slice(index).map((c) => [...c] as CommandRecord),
    queueCommands: (records) => engine.sim.replay(records),
    liveInput: (on) => { engine.sim.liveInput = on; },
    replayBundle: (note) => panel.bundle(note),
    playReplay: (bundle) => panel.play(bundle),
    replayState: () => panel.state,
  };
}
