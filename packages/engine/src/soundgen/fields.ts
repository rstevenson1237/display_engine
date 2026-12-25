/**
 * Every field of every spec as data (docs/handoff/image_tools-soundgen-S1-S3.md A.2), and the one place that reads it: `fill*` checks a spec and
 * writes its defaults in. A bad field, or one that does not exist, throws an error naming the field, the value and what
 * is allowed. Changing a default changes samples, so it needs a rise of GENERATION.
 */
import { MATERIAL_NAMES } from './materials.ts';
import { chordsOf, degreesOf, SCALES, tonicOf } from './theory.ts';
import type { Block, Field, Fields, LayerSpec, RenderOptions, SoundSpec, SpecFields, StyleSpec, TuneSpec } from './types.ts';

/** The longest sound and the longest tune, in seconds. */
export const MAX_SOUND = 30, MAX_TUNE = 60;

const num = (dflt: number, min: number, max: number, help: string): Field => ({ type: 'number', default: dflt, min, max, help });
const int = (dflt: number, min: number, max: number, help: string): Field => ({ type: 'integer', default: dflt, min, max, help });
const choice = (values: readonly string[], dflt: string | undefined, help: string): Field => ({ type: 'choice', ...(dflt !== undefined && { default: dflt }), values, help });
const text = (dflt: string | undefined, form: string, help: string): Field => ({ type: 'text', ...(dflt !== undefined && { default: dflt }), form, help });

const material = () => choice(MATERIAL_NAMES, undefined, 'What the body is made of.');
const size = (dflt: number) => num(dflt, 0.01, 100, 'Size of the body: twice the size sounds an octave lower.');
const force = (dflt: number) => num(dflt, 0.01, 4, 'How hard the blow is: harder is louder and brighter.');
const length = () => num(1, 0.01, MAX_SOUND, 'Seconds it lasts.');

export const FIELDS: SpecFields = {
  sound: {
    blocks: { type: 'list', min: 1, max: 32, help: 'The parts of the sound, played together, each after its own delay.' },
    variants: int(1, 1, 16, 'How many versions there are, so repeats differ.'),
    loop: num(0, 0, MAX_SOUND, 'Seconds of loop, at least 0.05; 0 for a sound that ends.'),
    level: num(-14, -60, 0, 'Loudness in dB, measured over the loudest 50 ms.'),
  },
  block: {
    kind: choice(['strike', 'scatter', 'scrape', 'flow', 'tone'], undefined, 'Which kind of part it is.'),
    delay: num(0, 0, MAX_SOUND, 'Seconds before it starts.'),
    gain: num(1, 0, 10, 'Loudness against the other parts.'),
    vary: num(0.3, 0, 1, 'How much variants differ.'),
  },
  blocks: {
    strike: {
      material: material(), size: size(1), pitch: num(0, 0, 20000, 'Hz of the lowest tone; 0 takes it from the size.'), force: force(1),
      damp: num(1, 0.01, 20, 'Multiplies how long it rings.'),
    },
    scatter: {
      material: material(), count: int(30, 1, 400, 'How many pieces.'), over: num(0.3, 0, MAX_SOUND, 'Seconds the pieces are spread over. As long as the loop or longer: spread evenly round it.'),
      size: size(0.1), spread: num(0.5, 0, 1, 'The range of piece sizes: 0 all alike, 1 from a quarter to four times.'), force: force(0.5),
      fall: num(0.5, 0, 1, 'How much later pieces fade.'),
    },
    scrape: {
      material: material(), length: length(), size: size(0.4), rate: num(40, 1, 1000, 'Blows a second at the start and end.'),
      peak: num(110, 1, 1000, 'Blows a second halfway through.'), force: force(0.5),
    },
    flow: {
      length: num(1, 0.01, MAX_SOUND, 'Seconds it lasts. As long as the loop or longer: a steady flow with no start or end.'),
      low: num(200, 20, 20000, 'Hz of the bottom of the band.'), high: num(800, 20, 20000, 'Hz of the top of the band; not under low.'),
      sway: num(0.5, 0, 1, 'How far the band and the loudness move.'), 'sway-rate': num(0.3, 0, 20, 'Hz of that movement.'),
      attack: num(0.05, 0, MAX_SOUND, 'Seconds to rise, inside the length.'), decay: num(0.3, 0, MAX_SOUND, 'Seconds to fall, inside the length.'),
    },
    tone: {
      wave: choice(['sine', 'square', 'triangle', 'saw', 'noise'], 'sine', 'The shape of the wave.'), pitch: num(440, 1, 20000, 'Hz at the start.'),
      slide: num(0, -20000, 20000, 'Hz added by the end.'), attack: num(0.01, 0, MAX_SOUND, 'Seconds to rise.'), hold: num(0, 0, MAX_SOUND, 'Seconds at full loudness.'),
      decay: num(0.2, 0, MAX_SOUND, 'Seconds to fall.'), cutoff: num(0, 0, 20000, 'Hz of a low-pass filter; 0 for none.'),
      vibrato: num(0, 0, 1, 'How far the pitch swings each way, as a fraction of the pitch at that moment.'), 'vibrato-rate': num(6, 0, 100, 'Swings a second.'),
      repeat: int(1, 1, 100, 'How many times it plays.'), gap: num(0, 0, MAX_SOUND, 'Seconds between repeats.'),
    },
  },
  tune: {
    tempo: num(90, 20, 400, 'Beats a minute.'), beats: int(4, 1, 16, 'Beats a bar.'), bars: int(8, 1, 256, 'Bars in the loop. The tune may last at most 60 seconds.'),
    chords: text('I', 'roman numerals I to VII with spaces between, lower case for minor', 'One chord a bar, repeated to fill the bars.'),
    level: num(-18, -60, 0, 'Loudness of all layers together in dB, measured over the loudest 400 ms.'),
    layers: { type: 'list', min: 1, max: 8, help: 'The parts that play in step.' },
  },
  layer: {
    id: text(undefined, 'letters, digits, dots, dashes and underscores', 'The name of the layer, different from the others.'),
    from: text('', 'any text', 'The intensity it joins at. Passed through unchanged.'),
    instrument: choice(['pad', 'pluck', 'bass', 'bell', 'lead', 'drone', 'drum', 'shaker'], undefined, 'What plays it.'),
    pattern: text('x', '1 to 64 of x, X and . with at least one x or X', 'One bar of equal steps: x a note, X a louder note, . a rest.'),
    notes: text('chord', "'root', 'chord', 'scale', or degrees 1 to 22 and . with spaces between", 'Which notes it plays. Drum and shaker ignore it.'),
    octave: int(4, 0, 8, 'Octave 4 holds middle C.'), gain: num(1, 0, 10, 'Loudness against the other layers.'), pan: num(0, -1, 1, '-1 left to 1 right. Passed through, not applied.'),
  },
  style: {
    brightness: num(0.5, 0, 1, '0 dark to 1 bright.'), roughness: num(0.3, 0, 1, '0 clean to 1 rough: more contact noise and looser tuning of what rings.'),
    ring: num(1, 0.05, 10, 'Multiplies how long everything rings.'),
    key: text('C', 'a letter A to G, then # or b or nothing', 'The key of tunes.'), scale: choice(Object.keys(SCALES), 'major', 'The scale of tunes.'),
    echo: num(0.3, 0, 1, 'Echo mixed into tunes. Sounds stay dry.'),
  },
  options: {
    seed: int(1, 0, 4294967295, 'Decides every random choice.'), variant: int(0, 0, 15, 'Which version, under the number of variants.'),
    rate: int(44100, 8000, 96000, 'Samples a second.'),
  },
};

type Dict = Record<string, unknown>;
/** A type with every optional field present, as `fill*` returns it. */
export type Filled<T> = T extends unknown ? { [K in keyof T]-?: T[K] } : never;
export type FilledSound = Omit<Filled<SoundSpec>, 'blocks'> & { blocks: Filled<Block>[] };
export type FilledTune = Omit<Filled<TuneSpec>, 'layers'> & { layers: Filled<LayerSpec>[] };

const show = (v: unknown): string => {
  const s = typeof v === 'number' || v === undefined ? String(v) : JSON.stringify(v) ?? typeof v;
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
};
const bad = (at: string, v: unknown, allowed: string): never => { throw new Error(`${at}: ${show(v)} is not allowed; ${allowed}`); };

/** What a field takes, in words. */
export function allowedOf(f: Field): string {
  switch (f.type) {
    case 'number': return `a number from ${f.min} to ${f.max}`;
    case 'integer': return `a whole number from ${f.min} to ${f.max}`;
    case 'choice': return `one of ${f.values!.join(', ')}`;
    case 'list': return `a list of ${f.min} to ${f.max}`;
    case 'text': return f.form!;
  }
}

function checkField(at: string, f: Field, v: unknown): void {
  const ok = f.type === 'text' ? typeof v === 'string'
    : f.type === 'choice' ? f.values!.includes(v as string)
      : f.type === 'list' ? Array.isArray(v) && v.length >= f.min! && v.length <= f.max!
        : typeof v === 'number' && v >= f.min! && v <= f.max! && (f.type === 'number' || Math.floor(v) === v);
  if (!ok) bad(at, v, allowedOf(f));
}

/** A spec's object with its defaults written in. `at` is the path before each field's name (`blocks[1].`). */
function fill(spec: unknown, fields: Fields, at: string, what: string): Dict {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error(`${at ? at.slice(0, -1) : what}: ${show(spec)} is not allowed; an object with ${Object.keys(fields).join(', ')}`);
  for (const [k, v] of Object.entries(spec)) {
    if (v !== undefined && !Object.hasOwn(fields, k)) throw new Error(`${at}${k}: unknown field (${show(v)}) of a ${what}; allowed: ${Object.keys(fields).join(', ')}`);
  }
  const out: Dict = {};
  for (const [k, f] of Object.entries(fields)) {
    const v = (spec as Dict)[k] ?? f.default;
    if ((spec as Dict)[k] === null) bad(at + k, null, allowedOf(f));
    if (v === undefined) throw new Error(`${at}${k}: missing; ${allowedOf(f)}`);
    checkField(at + k, f, v);
    out[k] = v;
  }
  return out;
}

export function fillSound(spec: SoundSpec): FilledSound {
  const s = fill(spec, FIELDS.sound, '', 'sound') as unknown as FilledSound;
  if (s.loop > 0 && s.loop < 0.05) bad('loop', s.loop, `0, or a number from 0.05 to ${MAX_SOUND}`);
  s.blocks = s.blocks.map((b, i) => {
    const at = `blocks[${i}].`, kind = (b as Block | null)?.kind as Block['kind'];
    if (!b || typeof b !== 'object') throw new Error(`blocks[${i}]: ${show(b)} is not allowed; an object with a kind`);
    if (!Object.hasOwn(FIELDS.blocks, String(kind))) bad(`${at}kind`, kind, allowedOf(FIELDS.block.kind!));
    const f = fill(b, { ...FIELDS.block, ...FIELDS.blocks[kind] }, at, kind) as unknown as Filled<Block>;
    if (f.kind === 'flow' && f.high < f.low) bad(`${at}high`, f.high, `not under low (${f.low})`);
    return f;
  });
  return s;
}

export function fillTune(spec: TuneSpec): FilledTune {
  const t = fill(spec, FIELDS.tune, '', 'tune') as unknown as FilledTune;
  if (!chordsOf(t.chords)) bad('chords', t.chords, allowedOf(FIELDS.tune.chords!));
  const seconds = (t.bars * t.beats * 60) / t.tempo, ids = new Set<string>();
  if (seconds > MAX_TUNE) bad('bars', t.bars, `the tune would last ${seconds.toFixed(1)} seconds, and may last at most ${MAX_TUNE}`);
  t.layers = t.layers.map((l, i) => {
    const at = `layers[${i}].`, f = fill(l, FIELDS.layer, at, 'layer') as unknown as Filled<LayerSpec>;
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(f.id)) bad(`${at}id`, f.id, allowedOf(FIELDS.layer.id!));
    if (ids.has(f.id)) bad(`${at}id`, f.id, 'an id no other layer has');
    ids.add(f.id);
    if (!/^(?=.*x)[x.]{1,64}$/i.test(f.pattern)) bad(`${at}pattern`, f.pattern, allowedOf(FIELDS.layer.pattern!));
    if (!['root', 'chord', 'scale'].includes(f.notes) && !degreesOf(f.notes)) bad(`${at}notes`, f.notes, allowedOf(FIELDS.layer.notes!));
    return f;
  });
  return t;
}

export function fillStyle(style: StyleSpec = {}): Filled<StyleSpec> {
  const s = fill(style, FIELDS.style, 'style.', 'style') as unknown as Filled<StyleSpec>;
  if (tonicOf(s.key) === undefined) bad('style.key', s.key, allowedOf(FIELDS.style.key!));
  return s;
}

/** The options of a call. `variants`: how many the sound has; absent for a tune, which takes no variant. */
export function fillOptions(options: RenderOptions = {}, variants?: number): Filled<RenderOptions> {
  const { variant, ...forTune } = FIELDS.options;
  const o = fill(options, variants === undefined ? forTune : { ...forTune, variant: variant! }, '', variants === undefined ? "tune's options" : "sound's options") as unknown as Filled<RenderOptions>;
  if (variants === undefined) o.variant = 0;
  else if (o.variant >= variants) bad('variant', o.variant, `the sound has variants ${variants}, so 0 to ${variants - 1}`);
  return o;
}
