// E19 tests in Node (docs/design/E19-generated-sound.md section 4): the KDL fields against the library's list, mistakes
// refused when content is built, records rendered through the library, variants, and the layers an intensity opens. The
// page itself is covered by tests/accept/generated-sound.spec.ts.

import { checkSound, FIELDS, renderSound as libraryRender, renderTune, soundKey as librarySoundKey, tuneKey, type Fields } from '../soundgen/index.ts';
import { describe, expect, it } from 'vitest';
import { createSim, registerPlugins, type Plugin, type Schema } from '../core/index.ts';
import { compileContent, loadLevel } from '../content/index.ts';
import { compileOrThrow, gameLayer } from '../content/fixtures.ts';
import { GenCache } from '../procgen/cache.ts';
import { WorkerPool, type GenJob, type GenReply, type WorkerLike } from '../procgen/pool.ts';
import { serveGenerators } from '../procgen/serve.ts';
import { scenePlugin } from '../scene/index.ts';
import { SoundBank } from './bank.ts';
import { BLOCK_KINDS, IntensityKind, SoundKind, SoundStyleKind, soundSpec, TuneKind, tuneSpec, VariantPicker } from './generated.ts';
import { audioContent } from './kinds.ts';
import { levelSounds } from './names.ts';
import { renderSound, soundKey, soundRequests, tuneRequest } from './render.ts';
import { IntensityRequested } from './sim/index.ts';
import { randomStream, seedOf } from './synth.ts';
import { layersAt } from './tune.ts';

const RATE = 8000;
const plugins = [scenePlugin, audioContent];

const FILES = {
  'game.kdl': 'game title="Generated"',
  'audio.kdl': `
sound-style "default" roughness=0.4 key="D" scale="minor"
sound-style "bright" brightness=0.9 key="A"
intensity "calm" level=0
intensity "fight" level=2 fade=0.5
sound "clash" variants=3 {
    tone pitch=300 decay=0.1
    strike "metal" pitch=620 damp=0.5
    strike "wood" delay=0.02 gain=0.5
}
sound "wind" loop=0.5 style="bright" {
    flow length=0.5 sway-rate=2
}
cue "hit" sound="clash"
cue "gust" sound="wind"
tune "song" tempo=240 bars=1 chords="i" {
    layer "pad" instrument="pad"
    layer "drums" from="fight" instrument="drum" pattern="x.x." pan=-0.5
}
music "battle" tune="song"
`,
  'level.kdl': `
level "pit" {
    on "level-loaded" {
        play-music "battle"
        music-intensity "fight" fade=3
        play-sound "hit"
        play-sound "gust"
    }
}
`,
};
const content = compileOrThrow(FILES, plugins);
const clash = content.get(SoundKind, 'clash');
const song = content.get(TuneKind, 'song');
const style = content.get(SoundStyleKind, 'default');

/** The compile errors of `audio` as one string each. */
const errorsOf = (audio: string): string[] =>
  compileContent(gameLayer({ 'game.kdl': 'game title="Bad"', 'audio.kdl': audio }), plugins).errors.map((e) => `${e.line} ${e.code} ${e.message}`);

describe('the KDL fields and the library\'s FIELDS', () => {
  /** What differs between a schema and the library's fields: names, types, defaults and allowed values. */
  const differences = (schema: Schema, fields: Fields, extra: string[] = []): string[] => {
    const out: string[] = [];
    for (const name of Object.keys(schema)) if (!(name in fields) && !extra.includes(name)) out.push(`${name} is not in the library`);
    for (const [name, f] of Object.entries(fields)) {
      const field = schema[name];
      if (field === undefined) { out.push(`${name} is missing`); continue; }
      if (f.type === 'list') { if (field.kind !== 'list') out.push(`${name} is no list`); continue; }
      const required = f.default === undefined;
      const inner = required && f.type === 'choice' ? field.info.item! : field;
      const kinds = { number: 'num', integer: 'int', text: 'str', choice: 'oneOf' };
      if (inner.kind !== kinds[f.type] && !(name === 'from' && inner.kind === 'ref')) out.push(`${name} is ${inner.kind}, not ${f.type}`);
      const expected = required ? (f.type === 'choice' ? null : '') : f.default;
      if (field.create() !== expected) out.push(`${name} defaults to ${String(field.create())}, not ${String(expected)}`);
      if (f.values !== undefined && [...inner.info.values!].sort().join() !== [...f.values].sort().join()) out.push(`${name} allows other values`);
    }
    return out;
  };

  it('do not differ', () => {
    const { blocks: _blocks, ...sound } = FIELDS.sound;
    expect(differences(SoundKind.schema, sound, ['style', ...BLOCK_KINDS])).toEqual([]);
    expect(BLOCK_KINDS).toEqual(FIELDS.block['kind']!.values);
    const { kind: _kind, ...shared } = FIELDS.block;
    for (const kind of BLOCK_KINDS) {
      expect(differences(SoundKind.schema[kind]!.info.item!.info.fields!, { ...shared, ...FIELDS.blocks[kind] })).toEqual([]);
    }
    expect(differences(TuneKind.schema, FIELDS.tune, ['style'])).toEqual([]);
    expect(differences(TuneKind.schema['layers']!.info.item!.info.fields!, FIELDS.layer)).toEqual([]);
    expect(differences(SoundStyleKind.schema, FIELDS.style)).toEqual([]);
  });

  it('can each be written in KDL and reach the library', () => {
    // A value for each field: its default, or one that the library takes where there is none.
    const values: Record<string, string> = { material: '"ice"', instrument: '"bell"', id: '"one"', from: '"fight"' };
    const write = (fields: Fields, skip: string[] = []): string => Object.entries(fields).filter(([n, f]) => !skip.includes(n) && f.type !== 'list')
      .map(([n, f]) => `${n}=${values[n] ?? JSON.stringify(f.default)}`).join(' ');
    const all = compileOrThrow({
      'game.kdl': 'game title="All"',
      'audio.kdl': `
intensity "fight"
sound-style "default" ${write(FIELDS.style)}
sound "all" ${write(FIELDS.sound)} {
${BLOCK_KINDS.map((k) => `    ${k} ${write({ ...FIELDS.block, ...FIELDS.blocks[k] }, ['kind'])}`).join('\n')}
}
tune "all" ${write(FIELDS.tune)} {
    layer ${write(FIELDS.layer)}
}
`,
    }, plugins);
    const spec = soundSpec(all.get(SoundKind, 'all'));
    expect(Object.keys(spec).sort()).toEqual(Object.keys(FIELDS.sound).sort());
    spec.blocks.forEach((b) => expect(Object.keys(b).sort()).toEqual(Object.keys({ ...FIELDS.block, ...FIELDS.blocks[b.kind] }).sort()));
    const tune = tuneSpec(all.get(TuneKind, 'all'));
    expect(Object.keys(tune).sort()).toEqual(Object.keys(FIELDS.tune).sort());
    expect(Object.keys(tune.layers[0]!).sort()).toEqual(Object.keys(FIELDS.layer).sort());
  });
});

describe('a mistake in a sound or a tune', () => {
  it('stops the content build, at the record, in the file\'s own words', () => {
    expect(errorsOf('sound "a" {\n    strike\n}')).toEqual([expect.stringMatching(/^1 E-VALUE sound "a": strike\.material: missing/)]);
    expect(errorsOf('sound "a"')).toEqual([expect.stringContaining('sound "a": blocks: [] is not allowed')]);
    expect(errorsOf('sound "a" {\n    flow\n    flow low=900\n}')).toEqual([expect.stringContaining('flow 2 of 2.high: 800 is not allowed')]);
    expect(errorsOf('tune "t" {\n    layer "x" instrument="pad" notes="zz"\n}')).toEqual([expect.stringContaining('layer "x".notes: "zz"')]);
    expect(errorsOf('tune "t" bars=200 {\n    layer "x" instrument="pad"\n}')).toEqual([expect.stringContaining('may last at most 60')]);
    expect(errorsOf('sound-style "default" key="H"')).toEqual([expect.stringContaining('style.key: "H"')]);
  });

  it('is found by the fields first, with the nearest name', () => {
    expect(errorsOf('sound "a" {\n    strike "metl"\n}')).toEqual([expect.stringContaining('Did you mean "metal"')]);
    expect(errorsOf('intensity "fight"\ntune "t" {\n    layer "x" instrument="pad" from="figt"\n}'))
      .toEqual([expect.stringContaining('no intensity with the id "figt". Did you mean "fight"')]);
  });

  it('includes a cue with two sources, and music with two', () => {
    const sound = 'sound "a" {\n    tone\n}\n';
    expect(errorsOf(`${sound}cue "c" sound="a" {\n    synth\n}`)).toEqual([expect.stringContaining('4 E-VALUE cue "c": write synth layers or sound=')]);
    expect(errorsOf(`${sound}cue "c" sound="a"\nmusic "m" cue="c" file="x.ogg"`)).toEqual([expect.stringContaining('name one of cue, tune and file')]);
  });
});

/** Answers through the engine's own worker code. */
class FakeWorker implements WorkerLike {
  onmessage: ((event: { data: GenReply }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  postMessage(job: GenJob): void {
    const scope = {
      onmessage: null as ((e: { data: GenJob }) => void) | null,
      postMessage: (r: GenReply) => queueMicrotask(() => this.onmessage?.({ data: r })),
    };
    serveGenerators([], scope);
    scope.onmessage!({ data: structuredClone(job) });
  }
  terminate(): void {}
}

const makeBank = () => {
  const warnings: string[] = [];
  const pool = new WorkerPool(() => new FakeWorker(), 1);
  const bank = new SoundBank<Float32Array[]>({
    make: (channels) => channels.map((c) => c.slice()), pool: () => pool, cache: new GenCache({ storage: undefined }),
    warn: (_k, m) => warnings.push(m),
  });
  return { bank, warnings };
};

describe('rendering', () => {
  const seed = seedOf('clash');

  it('gives the library\'s own keys and samples, for every variant', async () => {
    expect(seedOf('sword-hit')).toBe(1022581974); // The handoff's example.
    const requests = soundRequests('clash', clash, style, RATE);
    expect(requests).toHaveLength(3);
    const spec = {
      variants: 3,
      blocks: [
        { kind: 'strike' as const, material: 'metal' as const, pitch: 620, damp: 0.5 },
        { kind: 'strike' as const, material: 'wood' as const, delay: 0.02, gain: 0.5 },
        { kind: 'tone' as const, pitch: 300, decay: 0.1 },
      ],
    };
    const { bank } = makeBank();
    await bank.prepare(requests);
    expect(bank.stats()).toMatchObject({ buffers: 3, rendered: 3, failed: 0 });
    requests.forEach((r, variant) => {
      const options = { seed, variant, rate: RATE };
      expect(soundKey(r)).toBe(`sound-${librarySoundKey(spec, { roughness: 0.4, key: 'D', scale: 'minor' }, options)}`);
      expect(bank.get(r)).toEqual([libraryRender(spec, style, options).samples]);
    });
    expect(bank.stats().late).toEqual([]);
    expect(checkSound(soundSpec(clash), style).filter((c) => c.status === 'fail')).toEqual([]);
  });

  it('gives a tune one channel for each layer', async () => {
    const request = tuneRequest('song', song, style, RATE);
    const options = { seed: seedOf('song'), rate: RATE };
    expect(soundKey(request)).toBe(`tune-${tuneKey(tuneSpec(song), style, options)}`);
    const { bank } = makeBank();
    await bank.prepare([request]);
    expect(bank.stats()).toMatchObject({ rendered: 1, failed: 0 });
    expect(bank.get(request)).toEqual(renderTune(tuneSpec(song), style, options).layers.map((l) => l.samples));
    expect(bank.get(request)).toHaveLength(2);
  });

  it('makes a new sound when its style changes', () => {
    const [first] = soundRequests('clash', clash, style, RATE);
    const [other] = soundRequests('clash', clash, content.get(SoundStyleKind, 'bright'), RATE);
    expect(soundKey(other!)).not.toBe(soundKey(first!));
    expect(renderSound(other!)).not.toEqual(renderSound(first!));
  });

  it('turns a request the library refuses into silence and one warning that names it', async () => {
    const good = soundRequests('clash', clash, style, RATE)[0]!;
    const bad = { ...good, id: 'bad', data: { blocks: [] } } as typeof good;
    const { bank, warnings } = makeBank();
    expect([...bank.get(bad, 'some-key')[0]!]).toEqual([0]);
    expect(warnings).toEqual([expect.stringMatching(/sound "bad" cannot be made, so it is silent: blocks/)]);
  });
});

describe('a level\'s generated sounds', () => {
  it('are found through its cues and music', () => {
    const names = levelSounds(content, registerPlugins(plugins.concat(content.plugins as Plugin[])), 'pit');
    expect([...names.cues].sort()).toEqual(['gust', 'hit']);
    expect([...names.tunes]).toEqual(['song']);
  });

  it('follow an intensity that its rules set', () => {
    const sim = createSim({ content, plugins, seed: 1 });
    const heard: unknown[] = [];
    sim.on(IntensityRequested, (e) => heard.push([e.intensity, e.fade]));
    loadLevel(sim.world, 'pit');
    sim.tick(2);
    expect(heard).toEqual([['fight', 3]]);
  });
});

describe('variants', () => {
  it('all play, and never twice running', () => {
    const picker = new VariantPicker(randomStream(1));
    const picks = Array.from({ length: 300 }, () => picker.next('a', 4));
    expect(new Set(picks)).toEqual(new Set([0, 1, 2, 3]));
    picks.forEach((p, i) => expect(p).not.toBe(picks[i - 1]));
    expect(Array.from({ length: 4 }, () => picker.next('b', 2)).join('')).toMatch(/^(0101|1010)$/);
    expect(picker.next('c', 1)).toBe(0);
    expect(picker.next('c', 1)).toBe(0);
  });
});

describe('intensity', () => {
  it('opens the layers that join at or below it', () => {
    const layers = ['', 'calm', 'fight'].map((from) => ({ id: from, from, pan: 0 }));
    const level = (id: string): number => (content.has(IntensityKind, id) ? content.get(IntensityKind, id).level : -Infinity);
    expect(layersAt(layers, 'calm', level)).toEqual([true, true, false]);
    expect(layersAt(layers, 'fight', level)).toEqual([true, true, true]);
    expect(layersAt(layers.slice(0, 1), null, level)).toEqual([true]);
  });
});
