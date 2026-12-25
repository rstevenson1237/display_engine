// Sounds and tunes that the soundgen library makes (docs/design/E19-generated-sound.md): their content kinds, built from
// the library's own list of fields, and the specs their records turn into. A record is checked by the library when
// content is built, so a mistake is an error with a file and line.

import {
  FIELDS, soundKey, tuneKey, type Block, type Fields, type SoundSpec, type StyleSpec, type TuneSpec,
} from '../soundgen/index.ts';
import { defineKind, t, type DataOf, type Field, type Kind, type Schema } from '../core/index.ts';

/** The kinds of block a sound is made of, in the order the engine passes them. */
export const BLOCK_KINDS = Object.keys(FIELDS.blocks) as Block['kind'][];

/** The style records name when they name none. */
export const DEFAULT_STYLE = 'default';

/** One library field as a content field. One that the library requires is null until it is written. */
function contentField(field: Fields[string]): Field<any> {
  switch (field.type) {
    case 'number': return t.num(field.default as number);
    case 'integer': return t.int(field.default as number);
    case 'text': return t.str((field.default as string | undefined) ?? '');
    case 'choice': {
      const values = field.values as [string, ...string[]];
      // `oneOf` takes its first value as the default, so the library's default goes first.
      return field.default === undefined ? t.maybe(t.oneOf(...values))
        : t.oneOf(field.default as string, ...values.filter((v) => v !== field.default));
    }
    case 'list': throw new Error('a list field needs a schema of its own');
  }
}

/** Library fields as a schema, without the ones named in `skip`. Its keys are the library's names, `sway-rate` too. */
function contentFields(fields: Fields, skip: readonly string[] = []): Schema {
  return Object.fromEntries(Object.entries(fields).filter(([name]) => !skip.includes(name)).map(([name, f]) => [name, contentField(f)]));
}

const blockList = (kind: Block['kind']): Field<any> => {
  const fields = { ...contentFields(FIELDS.block, ['kind']), ...contentFields(FIELDS.blocks[kind]) };
  return t.list(t.struct(fields, { args: 'material' in fields ? ['material'] : [] }), { each: kind });
};

const styleField = () => t.ref('sound-style', '');

/** Settings shared by a game's sounds. The record `default` holds for every sound and tune that names no other. */
export const SoundStyleKind: Kind<Schema> = defineKind('sound-style', contentFields(FIELDS.style), {
  check: (data) => problemsOf(() => soundKey({ blocks: [{ kind: 'tone' }] }, data as StyleSpec)),
});

/** A generated sound: blocks that play together, and how many variants of it there are. A cue plays it. */
export const SoundKind: Kind<Schema> = defineKind('sound', {
  style: styleField(),
  ...contentFields(FIELDS.sound, ['blocks']),
  ...Object.fromEntries(BLOCK_KINDS.map((kind) => [kind, blockList(kind)])),
}, { check: (data) => problemsOf(() => soundKey(soundSpec(data)), (path, i) => blockName(data, path, i)) });

/** A generated piece of music: layers that play in step. A music track plays it. */
export const TuneKind: Kind<Schema> = defineKind('tune', {
  style: styleField(),
  ...contentFields(FIELDS.tune, ['layers']),
  layers: t.list(t.struct({ ...contentFields(FIELDS.layer), from: t.ref('intensity', '') }, { args: ['id'] }), { each: 'layer' }),
}, {
  check: (data) => problemsOf(() => tuneKey(tuneSpec(data)),
    (_path, i) => `layer "${(data['layers'] as unknown as { id: string }[])[i]?.id ?? ''}"`),
});

/**
 * How tense the game is. A tune's layer plays while its `from` is an intensity at or below the current one, by `level`.
 */
export const IntensityKind = defineKind('intensity', {
  level: t.num(0),
  /** Seconds to change to this intensity. */
  fade: t.num(1),
});

export type SoundRecord = DataOf<typeof SoundKind.schema>;
export type TuneRecord = DataOf<typeof TuneKind.schema>;

/** A struct's written fields: a required one that nobody wrote is left out, so the library says that it is missing. */
const written = (data: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null));

/** The library's spec for a `sound` record: its blocks grouped by kind, each group in file order. */
export function soundSpec(record: SoundRecord): SoundSpec {
  const spec: Record<string, unknown> = {};
  for (const name of Object.keys(FIELDS.sound)) if (name !== 'blocks') spec[name] = record[name];
  spec['blocks'] = BLOCK_KINDS.flatMap((kind) =>
    (record[kind] as Record<string, unknown>[]).map((block) => ({ kind, ...written(block) })));
  return spec as unknown as SoundSpec;
}

/** The library's spec for a `tune` record. */
export function tuneSpec(record: TuneRecord): TuneSpec {
  const { style: _style, layers, ...fields } = record;
  return { ...fields, layers: (layers as Record<string, unknown>[]).map(written) } as unknown as TuneSpec;
}

/** A library message's `blocks[3]` as the file shows it: `strike 2 of 3`. */
function blockName(record: SoundRecord, path: string, index: number): string {
  let before = 0;
  for (const kind of BLOCK_KINDS) {
    const n = (record[kind] as unknown[]).length;
    if (index < before + n) return n === 1 ? kind : `${kind} ${index - before + 1} of ${n}`;
    before += n;
  }
  return path;
}

/** The mistake the library finds in a request, or none. `name` words its `blocks[0]` and `layers[0]` as KDL does. */
function problemsOf(request: () => unknown, name?: (path: string, index: number) => string): string[] {
  try {
    request();
    return [];
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return [name === undefined ? message : message.replace(/^\w+\[(\d+)\]/, (path, i: string) => name(path, Number(i)))];
  }
}

/** Picks which variant of a sound plays next: any but the one before, when there is more than one. */
export class VariantPicker {
  readonly #last = new Map<string, number>();
  readonly #random: () => number;

  /** `random` gives 0 to 1. */
  constructor(random: () => number) { this.#random = random; }

  next(sound: string, variants: number): number {
    if (variants <= 1) return 0;
    const last = this.#last.get(sound);
    let pick = Math.floor(this.#random() * (last === undefined ? variants : variants - 1));
    if (last !== undefined && pick >= last) pick += 1;
    this.#last.set(sound, pick);
    return pick;
  }
}
