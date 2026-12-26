// What the asset contracts share (docs/design/E27-asset-contracts.md section 4): the game's assets as the checks see them, and the checks for
// the rules N, R and C, which are the same for a model, a sprite, a portrait and an icon.

import { type Content } from '../content/index.ts';
import { type Field, type Kind, type Schema } from '../core/index.ts';
import { assetSources, type AssetSource, type Maker, type Pixels } from '../makers/index.ts';
import { briefsOf, type Brief } from '../review/brief.ts';
import { lookFor, THEME_COLOR, themeOf, type Look } from '../theme/index.ts';
import { luminance } from '../ui/theme.ts';
import { must, roundMathsDifferently, type ContractCheck } from './checking.ts';

/** What the checks of an asset contract run on: a game's makers, and its content with the records, the briefs and the theme. */
export interface GameAssets<M extends Maker> {
  makers: readonly M[];
  content: Content;
}

/** The asset that a maker of type `M` gives. */
export type Made<M extends Maker> = ReturnType<M['make']>;

/** One asset of the game, made and with its brief. */
export interface Asset<M extends Maker> {
  /** For messages, such as `dummy "straw"`. */
  name: string;
  source: AssetSource<M>;
  made: Made<M>;
  brief: Brief;
}

const nameOf = (s: AssetSource): string => `${s.maker.kind.name} "${s.record}"`;

/** Records and looks that throw when a maker writes to them. */
function frozen<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) frozen(v);
  }
  return value;
}

function make<M extends Maker>(s: AssetSource<M>, look: Look = s.look, data: AssetSource['data'] = s.data): Made<M> {
  return s.maker.make(frozen(data), frozen(structuredClone(look))) as Made<M>;
}

/** Every asset of the game that has a brief. N2 fails for the others. */
export function assetsOf<M extends Maker>(game: GameAssets<M>): Asset<M>[] {
  const briefs = briefsOf(game.content.data);
  return assetSources(game.makers, game.content).flatMap((source) => {
    const brief = briefs.get(`${source.maker.type} ${source.id}`);
    return brief === undefined ? [] : [{ name: nameOf(source), source, made: make(source), brief }];
  });
}

/** Any plain data as text, the same for the same numbers in any sort of list. */
const written = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v));

/**
 * Overwrites what a maker gave, as code that thinks it owns the asset may. `undo` gets what puts it back, so that a list that the maker still
 * uses fails its own check and does not spoil the others.
 */
function scribble(value: unknown, undo: (() => void)[]): void {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return;
  if (ArrayBuffer.isView(value)) {
    const list = value as Uint8Array, was = list.slice();
    undo.push(() => list.set(was));
    list.fill(0);
    return;
  }
  for (const v of Object.values(value)) scribble(v, undo);
  if (Array.isArray(value)) {
    const was = [...value as unknown[]];
    undo.push(() => value.splice(0, value.length, ...was));
    value.length = 0;
  }
}

/** Where in a maker's result something is not plain data, or undefined. */
function notPlain(value: unknown, at: string): string | undefined {
  if (value === undefined || typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return undefined;
  if (ArrayBuffer.isView(value)) return undefined;
  const proto: unknown = typeof value === 'object' && value !== null ? Object.getPrototypeOf(value) : undefined;
  if (proto !== Object.prototype && proto !== Array.prototype && proto !== null) return at;
  for (const [key, v] of Object.entries(value as object)) {
    const found = notPlain(v, at === '' ? key : `${at}.${key}`);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The paths of a schema's colour fields. `*` stands for each item of a list. */
function colorPaths(schema: Schema): string[][] {
  const within = (field: Field<unknown>): string[][] => {
    if (field.info.refKind === THEME_COLOR) return [[]];
    if (field.kind === 'maybe') return within(field.info.item!);
    if (field.kind === 'list') return within(field.info.item!).map((p) => ['*', ...p]);
    return field.kind === 'struct' ? colorPaths(field.info.fields!) : [];
  };
  return Object.entries(schema).flatMap(([name, field]) => within(field).map((p) => [name, ...p]));
}

/** A copy of a record with another colour at a path, and whether there was one. */
function recolored(value: unknown, path: readonly string[], color: string): { value: unknown; found: boolean } {
  if (value === null || value === undefined || value === '') return { value, found: false };
  const [first, ...rest] = path;
  if (first === undefined) return { value: color, found: true };
  if (first === '*') {
    const items = (value as unknown[]).map((v) => recolored(v, rest, color));
    return { value: items.map((i) => i.value), found: items.some((i) => i.found) };
  }
  const inner = recolored((value as Record<string, unknown>)[first], rest, color);
  return { value: { ...(value as object), [first]: inner.value }, found: inner.found };
}

/** A look in which every colour is the same one, and so is every shade of it. */
const oneColor = (look: Look, color: number): Look => ({
  colors: Object.fromEntries(Object.keys(look.colors).map((name) => [name, color])), line: color,
  shade: { ...look.shade, shadow: color, highlight: color, contrast: 0, saturation: 1 },
});

/** What the shared rules must know of a type of asset. */
export interface Judged<M extends Maker> {
  /** One such asset, for messages: `model`. */
  what: string;
  /** What is not whole in it. */
  problems(made: Made<M>): string[];
  /** What a brief must say, and whether it does. */
  brief: readonly { says: string; holds(brief: Brief): boolean }[];
  /** Every colour that it shows. */
  colors(made: Made<M>): Iterable<number>;
  /** The asset as the game gets it, once the last digits are rounded away. */
  file(made: Made<M>): unknown;
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** The checks for N1 to C2, which every asset contract has. */
export function sharedChecks<M extends Maker>(judged: Judged<M>): ContractCheck<GameAssets<M>>[] {
  const { what } = judged;
  const sources = (game: GameAssets<M>): AssetSource<M>[] => assetSources(game.makers, game.content);
  const check = (rule: string, name: string, run: (game: GameAssets<M>) => void): ContractCheck<GameAssets<M>> =>
    ({ rule, name, run: async (game) => run(game) });
  return [
    check('N1', `there is a ${what}, and each is whole`, (game) => {
      must(sources(game).length > 0, `there is no ${what} to check: list a maker, and write a record of its kind`);
      for (const m of game.makers) must(Number.isInteger(m.version) && m.version > 0, `the maker of ${m.kind.name} needs a version: 1, 2 and so on`);
      const seen = new Set<string>();
      for (const s of sources(game)) {
        must(!seen.has(s.id), `two records make a ${what} called "${s.id}"`);
        seen.add(s.id);
        const problems = judged.problems(make(s));
        must(problems.length === 0, `${nameOf(s)}: ${problems.join('; ')}`);
      }
    }),
    check('N2', 'each has a brief that says what it must do', (game) => {
      const briefs = briefsOf(game.content.data);
      for (const s of sources(game)) {
        const brief = briefs.get(`${s.maker.type} ${s.id}`);
        must(brief !== undefined, `${nameOf(s)} has no brief: write one with of="${s.maker.type}" for the asset "${s.id}"`);
        for (const { says, holds } of judged.brief) must(holds(brief), `the brief for ${nameOf(s)} does not say ${says}`);
      }
    }),
    check('R1', 'the same record and look give the same asset', (game) => {
      const all = sources(game);
      const undo: (() => void)[] = [];
      const first = all.map((s) => {
        let made: Made<M>;
        try {
          made = make(s);
        } catch (err) {
          throw new Error(`${nameOf(s)} cannot be made from a record and a look that may not be changed: ${err instanceof Error ? err.message : String(err)}`);
        }
        const text = written(made);
        scribble(made, undo);
        return text;
      });
      const same = all.map((s, i) => {
        try {
          return written(make(s)) === first[i];
        } catch {
          return false;
        }
      });
      for (const put of undo) put();
      all.forEach((s, i) => must(same[i]!, `${nameOf(s)} is different the second time: its maker uses chance, or keeps something, such as a list that it gives twice`));
    }),
    check('R2', 'nothing hangs on the clock, on chance or on the last digit of a sine', (game) => {
      for (const s of sources(game)) {
        const usual = written(judged.file(make(s)));
        const other = roundMathsDifferently(() => written(judged.file(make(s))));
        must(usual === other, `${nameOf(s)} is another ${what} on a machine with another clock, other random numbers or other last digits in Math.sin`);
      }
    }),
    check('R3', 'it is plain data', (game) => {
      for (const s of sources(game)) {
        const at = notPlain(make(s), '');
        must(at === undefined, `${nameOf(s)} gives something at "${at ?? ''}" that is not a number, a text, a list or a plain object, so nobody would free it`);
      }
    }),
    check('C1', 'every colour comes from the look', (game) => {
      for (const s of sources(game)) {
        for (const color of [0x4080c0, 0xc09040]) {
          for (const c of judged.colors(make(s, oneColor(s.look, color)))) {
            must(c === color, `${nameOf(s)} shows ${hex(c)} in a look where every colour is ${hex(color)}: that colour does not come from the theme`);
          }
        }
      }
    }),
    check('C2', 'every colour of the record shows', (game) => {
      const theme = themeOf(game.content);
      for (const maker of game.makers) {
        const schema = maker.kind.schema as Schema;
        const mine = sources(game).filter((s) => s.maker === maker);
        for (const path of colorPaths(schema)) {
          const tried = mine.flatMap((s) => {
            const { value, found } = recolored(s.data, path, '#13c7a9') as { value: AssetSource['data']; found: boolean };
            return found ? [written(make(s)) !== written(make(s, lookFor(schema, value, theme), value))] : [];
          });
          must(tried.length === 0 || tried.includes(true), `the colour "${path.join('.')}" of ${(maker.kind as Kind<Schema>).name} changes nothing in any ${what}`);
        }
      }
    }),
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Pictures, for sprites, portraits and icons

/** The colours of every pixel that can be seen. */
export function* colorsIn(data: ArrayLike<number>): Iterable<number> {
  for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 0) yield (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
}

export interface Extent { left: number; right: number; top: number; bottom: number; count: number }

/** The columns and rows, both ends included, that hold a pixel that can be seen, and how many such pixels there are. */
export function extentOf({ width, height, data }: Pixels): Extent {
  const out: Extent = { left: width, right: -1, top: height, bottom: -1, count: 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      out.left = Math.min(out.left, x);
      out.right = Math.max(out.right, x);
      out.top = Math.min(out.top, y);
      out.bottom = Math.max(out.bottom, y);
      out.count++;
    }
  }
  return out;
}

/**
 * How much of two pictures of one size differs, as a share of the pixels that either shows. `byLight` counts only what a person who sees
 * no colours can tell: a pixel that one lacks, or a clear step in brightness.
 */
export function difference(a: Pixels, b: Pixels, byLight = false): number {
  let seen = 0, differs = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const inA = a.data[i + 3]! > 0, inB = b.data[i + 3]! > 0;
    if (!inA && !inB) continue;
    seen++;
    if (inA !== inB) differs++;
    else if (byLight ? step(colorAt(a.data, i), colorAt(b.data, i)) >= 1.5 : [0, 1, 2, 3].some((k) => a.data[i + k] !== b.data[i + k])) differs++;
  }
  return seen === 0 ? 0 : differs / seen;
}

const colorAt = (data: ArrayLike<number>, i: number): number => (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
const step = (a: number, b: number): number => {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

/** Every two of a list. */
export const pairs = <T>(list: readonly T[]): [T, T][] => list.flatMap((a, i) => list.slice(i + 1).map((b): [T, T] => [a, b]));

export const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

/** The states that go round. The others play once and hold their end. */
export const LOOPS: Readonly<Record<string, boolean>> = { idle: true, walk: true, run: true, attack: false, hurt: false };

/** Fails unless an asset has the states its brief asks for, and those with a known name loop as they should. */
export function mustHaveStates(name: string, brief: Brief, states: Readonly<Record<string, { loop: boolean }>>): void {
  for (const state of brief.states) must(states[state] !== undefined, `${name} has no state "${state}", which its brief asks for`);
  for (const [state, { loop }] of Object.entries(states)) {
    const wanted = LOOPS[state];
    must(wanted === undefined || wanted === loop, `${name}: "${state}" must ${wanted === true ? 'loop' : 'play once'}`);
  }
}
