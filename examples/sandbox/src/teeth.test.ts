// The asset contracts' checks have teeth (docs/design/E27-asset-contracts.md section 6): each broken asset below fails the check for the rule it
// breaks, in the check's own words. Each is one of the sandbox's, with one thing wrong.

import { BoxGeometry, SphereGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { loadContent, type Content } from 'display-engine/content';
import { iconChecks } from 'display-engine/contracts/icon/checks';
import { modelChecks } from 'display-engine/contracts/model/checks';
import { portraitChecks } from 'display-engine/contracts/portrait/checks';
import { spriteChecks } from 'display-engine/contracts/sprite/checks';
import { type MadeModel, type MadePicture, type MadeSprite, type Maker, type ModelPart, type Pixels } from 'display-engine/makers';
import { content } from './content.gen.ts';
import { icons } from './makers/icon/index.ts';
import { models } from './makers/model/index.ts';
import { portraits } from './makers/portrait/index.ts';
import { sprites } from './makers/sprite/index.ts';

type ContractCheck = (typeof modelChecks | typeof spriteChecks | typeof portraitChecks | typeof iconChecks)[number];
type Kinds = Record<string, Record<string, Record<string, unknown>>>;
interface Game { makers: readonly any[]; content: Content }

/** The sandbox's content with its records changed. */
function changed(change: (kinds: Kinds) => void): Content {
  const { hash: _hash, ...data } = structuredClone(content.data) as typeof content.data & { hash?: string };
  change(data.kinds as unknown as Kinds);
  return loadContent(data as typeof content.data);
}

/** A game whose maker's assets go through `spoil`, which also gets the record, the look and how many assets came before. */
function spoiled<Made>(makers: readonly Maker[], spoil: (made: Made, record: any, look: any, n: number) => unknown): Game {
  let n = 0;
  return { content, makers: makers.map((m) => ({ ...m, make: (record: unknown, look: unknown) => spoil((m as any).make(record, look), record, look, n++) })) };
}

type Broken = Record<string, () => Game>;

/** Each broken game fails its rule's check, in words and not with a crash, and passes the others that it does not touch. */
function haveTeeth(checks: readonly ContractCheck[], broken: Broken): void {
  it.each(Object.keys(broken))('%s fails what breaks it', async (name) => {
    const rule = name.split(' ')[0]!;
    const check = checks.find((c) => c.rule === rule)!;
    const failure = await check.run(broken[name]!()).then(() => undefined, (e: unknown) => e);
    expect(failure, `${name} passed`).toBeInstanceOf(Error);
    expect((failure as Error).name, (failure as Error).message).toBe('Error');
  });
  it('each have a broken asset here', () => {
    expect([...new Set(Object.keys(broken).map((n) => n.split(' ')[0]!))].sort()).toEqual(checks.map((c) => c.rule).sort());
  });
}

const withBriefs = (makers: readonly Maker[], change: (brief: Record<string, unknown>) => void): Game =>
  ({ makers, content: changed((kinds) => Object.values(kinds['brief']!).forEach(change)) });

/** The faults that every type of asset can have. `scratch` puts a colour in the asset, and `nudge` changes it by an amount. */
function shared<Made>(makers: readonly Maker[], scratch: (made: Made, color: number) => Made, nudge: (made: Made, by: number) => Made): Broken {
  const kept = new Map<unknown, unknown>();
  return {
    'N1 no maker': () => ({ makers: [], content }),
    'N1 no version': () => ({ makers: makers.map((m) => ({ ...m, version: 0 })), content }),
    'N2 no brief': () => ({ makers, content: changed((kinds) => { kinds['brief'] = {}; }) }),
    'N2 an empty brief': () => withBriefs(makers, (b) => { b['reads'] = ''; }),
    'R1 counts': () => spoiled<Made>(makers, (made, _r, _l, n) => nudge(made, n + 1)),
    'R1 keeps its lists': () => spoiled<Made>(makers, (made, record) => {
      const key = JSON.stringify(record);
      if (!kept.has(key)) kept.set(key, made);
      return kept.get(key);
    }),
    'R1 changes the look': () => spoiled<Made>(makers, (made, _r, look) => { look.line = 1; return made; }),
    'R2 chance': () => spoiled<Made>(makers, (made) => nudge(made, Math.floor(Math.random() * 1000) * 2 + 1001)),
    'R2 the clock': () => spoiled<Made>(makers, (made) => nudge(made, Date.now() > 0 ? 2 : 1)),
    'R3 a class': () => spoiled<Made>(makers, (made) => ({ ...made, extra: new Map() })),
    'R3 a function': () => spoiled<Made>(makers, (made) => ({ ...made, extra: () => 1 })),
    'C1 a colour in code': () => spoiled<Made>(makers, (made) => scratch(made, 0xff0000)),
    'C2 a colour that is not used': () => ({
      content, makers: makers.map((m) => ({ ...m, make: (record: any, look: any) => {
        // The first colour that the record names is always drawn as the same one.
        const name = Object.keys(m.kind.schema).find((f) => (m.kind.schema as any)[f].info.refKind === 'theme-color')!;
        return (m as any).make({ ...record, [name]: '#808080' }, { ...look, colors: { ...look.colors, '#808080': 0x808080 } });
      } })),
    }),
  };
}

// ---------------------------------------------------------------------------------------------------------------

const box = (w: number, h: number, d: number, y: number, more: Partial<ModelPart> = {}): ModelPart => {
  const g = new BoxGeometry(w, h, d).translate(0, y, 0);
  return { positions: Array.from(g.getAttribute('position').array), triangles: Array.from(g.index!.array), color: 0x808080, bone: 'post', ...more };
};
const model = (spoil: (m: MadeModel, record: any) => MadeModel): (() => Game) => () => spoiled<MadeModel>(models, spoil);
const moved = (m: MadeModel, by: [number, number, number]): MadeModel => ({
  ...m, bones: m.bones!.map((b) => ({ ...b, at: [b.at[0] + by[0], b.at[1] + by[1], b.at[2] + by[2]] as const })),
  parts: m.parts.map((p) => ({ ...p, positions: Array.from(p.positions, (v, i) => v + by[i % 3]!) })),
});
const flipped = (p: ModelPart): ModelPart => ({ ...p, triangles: Array.from(p.triangles, (_, i, all = p.triangles) => all[i - (i % 3) + (2 - (i % 3))]!) });
const clip = (m: MadeModel, state: string, what: 'turn' | 'move', times: number[], values: number[]): MadeModel => ({
  ...m, clips: { ...m.clips, [state]: { duration: 1, loop: state === 'idle', tracks: [{ bone: 'body', what, times, values }] } },
});

describe('the model checks', () => haveTeeth(modelChecks, {
  ...shared<MadeModel>(models,
    (m, color) => ({ ...m, parts: [{ ...m.parts[0]!, color }, ...m.parts.slice(1)] }),
    (m, by) => ({ ...m, parts: [...m.parts, box(0.1, 0.1 + by * 1e-4, 0.1, 0.5)] })),
  'N1 a vertex that is not there': model((m) => ({ ...m, parts: [{ ...m.parts[0]!, triangles: [0, 1, 99999] }] })),
  'N1 a bone that is not there': model((m) => ({ ...m, parts: [{ ...m.parts[0]!, bone: 'tail' }] })),
  'R2 a wide angle': model((m) => ({ ...m, parts: [...m.parts, box(0.1, 0.1 + (Math.sin(1) * 1e9 % 1) * 0.1, 0.1, 0.5)] })),
  'C1 a glow in code': model((m) => ({ ...m, surfaces: { eyes: { glow: 0x00ff00 } } })),
  'M1 floats': model((m) => moved(m, [0, 0.2, 0])),
  'M1 beside its place': model((m) => moved(m, [2, 0, 0])),
  'M2 too high': () => withBriefs(models, (b) => { b['height'] = 1; }),
  'M3 too many triangles': () => withBriefs(models, (b) => { b['triangles'] = 100; }),
  'M4 inside out': model((m) => ({ ...m, parts: m.parts.map((p, i) => (i === 2 ? flipped(p) : p)) })),
  'M4 lit from the wrong side': model((m) => {
    const g = new SphereGeometry(0.2, 8, 6).translate(0, 0.5, 0);
    return { ...m, parts: [...m.parts, {
      positions: Array.from(g.getAttribute('position').array), triangles: Array.from(g.index!.array), normals: Array.from(g.getAttribute('normal').array, (v) => -v),
      color: 0, bone: 'post',
    }] };
  }),
  'M5 a surface that nothing has': model((m) => ({ ...m, surfaces: { steel: { metal: 1 } } })),
  'M5 two surfaces alike': model((m) => ({ ...m, surfaces: { a: {}, b: { rough: 1 } }, parts: m.parts.map((p, i) => ({ ...p, surface: i % 2 ? 'a' : 'b' })) })),
  'A1 no such state': model((m) => ({ ...m, clips: { idle: m.clips!['idle']! } })),
  'A1 hurt loops': model((m) => ({ ...m, clips: { ...m.clips, hurt: { ...m.clips!['hurt']!, loop: true } } })),
  'A2 stands still': model((m) => clip(m, 'hurt', 'turn', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1])),
  'A3 jumps': model((m) => clip(m, 'idle', 'turn', [0, 1], [0, 0, 0, 1, 0, 0.6, 0, 0.8])),
  'A4 walks off': model((m) => clip(m, 'hurt', 'move', [0, 1], [0, 0, 0, 3, 0, 0])),
  'A4 sinks': model((m) => clip(m, 'hurt', 'move', [0, 1], [0, 0, 0, 0, -1, 0])),
  'K1 no such socket': model((m) => ({ ...m, sockets: {} })),
  'K1 far away': model((m) => ({ ...m, sockets: { head: { bone: 'body', at: [0, 9, 0] } } })),
  'K1 stays behind': model((m) => ({ ...m, sockets: { head: { at: [0, 1, 0] } } })),
}));

// ---------------------------------------------------------------------------------------------------------------

/** Sets a pixel of a copy. */
const dot = (data: ArrayLike<number>, width: number, x: number, y: number, color: number): Uint8Array => {
  const out = Uint8Array.from(data);
  out.set([(color >> 16) & 255, (color >> 8) & 255, color & 255, 255], (y * width + x) * 4);
  return out;
};
/** Moves a picture, dropping what leaves it. */
const shift = (data: ArrayLike<number>, width: number, dx: number, dy: number): Uint8Array => {
  const out = new Uint8Array(data.length), height = data.length / 4 / width;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const fx = x - dx, fy = y - dy;
      if (fx < 0 || fy < 0 || fx >= width || fy >= height) continue;
      for (let k = 0; k < 4; k++) out[(y * width + x) * 4 + k] = data[(fy * width + fx) * 4 + k]!;
    }
  }
  return out;
};
type Frame = Uint8Array | Uint8ClampedArray;
/** Changes every frame of the states named, or of all. */
const frames = (s: MadeSprite, change: (data: Frame, i: number, facing: number, all: readonly Frame[]) => Frame, only?: string): MadeSprite => ({
  ...s, states: Object.fromEntries(Object.entries(s.states).map(([state, def]) => [state, only !== undefined && only !== state ? def
    : { ...def, frames: def.frames.map((list, f) => list.map((d, i) => change(d, i, f, list))) }])),
});
const sprite = (spoil: (s: MadeSprite) => MadeSprite): (() => Game) => () => spoiled<MadeSprite>(sprites, spoil);

describe('the sprite checks', () => haveTeeth(spriteChecks, {
  ...shared<MadeSprite>(sprites,
    (s, color) => frames(s, (d) => dot(d, s.width, 16, 25, color)),
    (s, by) => frames(s, (d) => dot(d, s.width, 16, 25, by))),
  'N1 a frame of another size': sprite((s) => frames(s, (d) => d.subarray(4))),
  'N1 a facing with no name': sprite((s) => ({ ...s, facings: ['front', 'side', 'back'] })),
  'S1 cut off': sprite((s) => frames(s, (d) => shift(d, s.width, 8, 0))),
  'S1 an empty frame': sprite((s) => frames(s, (d, i) => (i === 1 ? new Uint8Array(d.length) : d))),
  'S2 too low': () => withBriefs(sprites, (b) => { b['height'] = 2; }),
  'S3 floats': sprite((s) => frames(s, (d) => shift(d, s.width, 0, -5))),
  'S3 stands beside': sprite((s) => ({ ...s, anchor: [1, s.anchor[1]] })),
  'S4 one side is missing': sprite((s) => ({ ...s, facings: ['s', 'e'], states: Object.fromEntries(Object.entries(s.states).map(([n, d]) => [n, { ...d, frames: d.frames.slice(0, 2) }])) })),
  'S4 every side is the same': sprite((s) => ({ ...s, states: Object.fromEntries(Object.entries(s.states).map(([n, d]) => [n, { ...d, frames: d.frames.map(() => d.frames[0]!) }])) })),
  'A1 no such state': sprite((s) => ({ ...s, states: { idle: s.states['idle']!, walk: s.states['walk']! } })),
  'A1 walk plays once': sprite((s) => ({ ...s, states: { ...s.states, walk: { ...s.states['walk']!, loop: false } } })),
  'A2 one frame, repeated': sprite((s) => frames(s, (_d, _i, _f, all) => all[0]!, 'walk')),
  'A3 walks off': sprite((s) => ({ ...s, anchor: [s.anchor[0] - 13, s.anchor[1]] })),
  'A3 sinks': sprite((s) => frames(s, (d, i) => (i === 2 ? shift(d, s.width, 0, 2) : d), 'hurt')),
}));

// ---------------------------------------------------------------------------------------------------------------

const eachView = (p: MadePicture, change: (v: Pixels, name: string) => Pixels): MadePicture => ({ ...p, views: Object.fromEntries(Object.entries(p.views).map(([n, v]) => [n, change(v, n)])) });
const paintedOver = (p: MadePicture, x: number, y: number, color: number): MadePicture => eachView(p, (v) => ({ ...v, data: dot(v.data, v.width, x, y, color) }));
const portrait = (spoil: (p: MadePicture, record: any) => MadePicture): (() => Game) => () => spoiled<MadePicture>(portraits, spoil);
const icon = (spoil: (p: MadePicture, record: any) => MadePicture): (() => Game) => () => spoiled<MadePicture>(icons, spoil);
const flat = (width: number, height: number, color: number): Pixels =>
  ({ width, height, data: Uint8Array.from({ length: width * height * 4 }, (_, i) => [(color >> 16) & 255, (color >> 8) & 255, color & 255, 255][i % 4]!) });

describe('the portrait checks', () => haveTeeth(portraitChecks, {
  ...shared<MadePicture>(portraits, (p, color) => paintedOver(p, 1, 1, color), (p, by) => paintedOver(p, 1, 1, by)),
  'N1 a view with too few pixels': portrait((p) => eachView(p, (v) => ({ ...v, data: v.data.subarray(4) }))),
  'N1 a point outside': portrait((p) => ({ ...p, points: { eyes: [99, 0] } })),
  'P1 another size': portrait((p, r) => (r.beard ? eachView(p, (v) => ({ ...v, height: 47, data: v.data.slice(0, 47 * v.width * 4) })) : p)),
  'P2 uneven pixels': () => withBriefs(portraits, (b) => { b['pixels'] = 100; }),
  'P3 no such expression': portrait((p) => ({ ...p, views: { calm: p.views['calm']! } })),
  'P3 one face for all': portrait((p) => eachView(p, () => p.views['calm']!)),
  'P4 says nothing': portrait((p) => ({ views: p.views })),
  'P4 no eyes there': portrait((p) => ({ ...p, points: { eyes: [6, 6] } })),
  'P4 another height': portrait((p, r) => (r.beard ? { points: { eyes: [24, 28] }, views: eachView(p, (v) => ({ ...v, data: shift(v.data, v.width, 0, 5) })).views } : p)),
  'P5 another picture': portrait((p) => eachView(p, (v, n) => (n === 'angry' ? flat(v.width, v.height, 0x992222) : v))),
  'P6 twins': () => ({ makers: portraits, content: changed((kinds) => { kinds['villager']!['weaver'] = { ...kinds['villager']!['miller']!, face: 9 }; }) }),
}));

describe('the icon checks', () => haveTeeth(iconChecks, {
  ...shared<MadePicture>(icons, (p, color) => paintedOver(p, 12, 12, color), (p, by) => paintedOver(p, 12, 12, by)),
  'N1 no views': icon(() => ({ views: {} })),
  'I1 not square': icon((p) => eachView(p, (v) => ({ ...v, height: 23, data: v.data.slice(0, 23 * v.width * 4) }))),
  'I2 uneven pixels': () => withBriefs(icons, (b) => { b['pixels'] = 50; }),
  'I3 too small': icon((p) => eachView(p, (v) => ({ ...v, data: Uint8Array.from(v.data, (d, i) => {
    const x = (i >> 2) % v.width, y = Math.floor((i >> 2) / v.width);
    return Math.abs(x - 12) < 5 && Math.abs(y - 12) < 5 ? d : 0;
  }) }))),
  'I3 to one side': icon((p) => eachView(p, (v) => ({ ...v, data: Uint8Array.from(v.data, (d, i) => ((i >> 2) % v.width < 9 ? d : 0)) }))),
  'I4 touches the edge': icon((p) => paintedOver(p, 0, 12, 0)),
  'I5 only the colour differs': () => ({ makers: icons, content: changed((kinds) => {
    kinds['item']!['poison'] = { ...kinds['item']!['potion']!, main: '#e8b04c' };
    kinds['brief']!['poison'] = { ...kinds['brief']!['potion']!, asset: 'item/poison' };
  }) }),
  'I6 as dark as the panel': () => ({ makers: icons, content: changed((kinds) => { for (const i of Object.values(kinds['item']!)) i['main'] = i['other'] = 'panel'; }) }),
}));

it('a list that a maker gives twice fails its own check and spoils no other', async () => {
  const kept = spoiled<MadeModel>(models, (() => {
    const clips = new Map<unknown, unknown>();
    return (m: MadeModel, record: unknown) => {
      if (!clips.has(record)) clips.set(record, m.clips);
      return { ...m, clips: clips.get(record) };
    };
  })());
  const run = (rule: string): Promise<void> => modelChecks.find((c) => c.rule === rule)!.run(kept);
  await expect(run('R1')).rejects.toThrow(/keeps something/);
  await run('A2');
});
