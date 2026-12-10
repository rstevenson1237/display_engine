// Saved games as files (docs/design/E15-save-load-replay.md section 3.1). A save is a snapshot with what a slot list
// shows. It loads into a sim whose content has changed since: tuning comes from today's content, state from the save.

import { type RestoreReport, type Sim } from './sim.ts';
import { type Snapshot } from './snapshot.ts';
import { ENGINE_VERSION } from './version.ts';

export const SAVE_KIND = 'display-engine-save';
export const SAVE_FORMAT = 1;

export interface SaveFile {
  kind: typeof SAVE_KIND;
  format: number;
  /** The engine version that wrote it. */
  engine: string;
  /** The game's id, such as `crypt`. A save loads only into the same game. */
  game: string;
  /** What a slot list shows. */
  label: string;
  /** The level that was loaded, or "". */
  level: string;
  tick: number;
  snapshot: Snapshot;
}

/** Reads the loaded level from a snapshot's saved `LevelState`, or "" for none. */
export function levelOf(snapshot: Snapshot): string {
  const state = snapshot.resources['LevelState'];
  if (state !== null && typeof state === 'object' && !Array.isArray(state) && typeof state['level'] === 'string') {
    return state['level'];
  }
  return '';
}

/** Saves the game. Only between ticks. */
export function makeSave(sim: Sim, options: { game: string; label?: string }): SaveFile {
  const snapshot = sim.snapshot();
  const level = levelOf(snapshot);
  return {
    kind: SAVE_KIND,
    format: SAVE_FORMAT,
    engine: ENGINE_VERSION,
    game: options.game,
    label: options.label ?? (level === '' ? `tick ${snapshot.tick}` : `${level}, tick ${snapshot.tick}`),
    level,
    tick: snapshot.tick,
    snapshot,
  };
}

/** Checks that `json` is a save file, of this game when `game` is given. Throws a message a player could act on. */
export function readSave(json: unknown, game?: string): SaveFile {
  if (json === null || typeof json !== 'object' || (json as { kind?: unknown }).kind !== SAVE_KIND) {
    throw new Error('this is not a saved game');
  }
  const save = json as SaveFile;
  if (save.format !== SAVE_FORMAT) throw new Error(`this saved game has format ${String(save.format)}; this build reads ${SAVE_FORMAT}`);
  if (game !== undefined && save.game !== game) throw new Error(`this saved game is from "${save.game}", not "${game}"`);
  if (save.snapshot === null || typeof save.snapshot !== 'object') throw new Error('this saved game holds no snapshot');
  return save;
}

/** Loads a save into a sim, allowing content that has changed since it was made. Only between ticks. */
export function loadSave(sim: Sim, save: SaveFile): RestoreReport {
  return sim.restore(save.snapshot, { content: 'changed' });
}
