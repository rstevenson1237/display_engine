// What makers make, as files on disk (docs/design/E27-asset-contracts.md section 6).

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineKind, t } from '../../core/index.ts';
import { defineModelMaker, defineSpriteMaker, type Maker } from '../../makers/index.ts';
import { scenePlugin } from '../../scene/index.ts';
import { themeColor } from '../../theme/index.ts';
import { makeFiles, madeStale, writeMade, type MadeCache } from './makers.ts';
import { compileGame, type ContentConfig } from './node.ts';

let made = 0;
const wedges = defineModelMaker({
  kind: defineKind('wedge', { color: themeColor('accent'), tall: t.num(1) }), version: 1,
  make(d, look) {
    made++;
    if (d.tall === 0) throw new Error('a wedge needs a height');
    return { parts: [{ positions: [0, 0, 0, 1, 0, 0, 0, d.tall, 0], triangles: [0, 1, 2], color: look.colors[d.color]! }] };
  },
});
const dots = defineSpriteMaker({
  kind: defineKind('dot', { color: themeColor('accent') }), version: 1, pack: 'dots',
  make: () => ({
    width: 2, height: 2, anchor: [1, 2], facings: ['s'], states: { idle: { loop: true, durations: [100], frames: [[new Uint8Array(16).fill(200)]] } },
  }),
});

let dir = '';
const write = (file: string, text: string): void => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
};
const config = (makers: Maker[]): ContentConfig =>
  ({ title: 'x', layers: ['content', 'art.gen'], plugins: [scenePlugin], art: { exportDir: 'public/assets' }, makers });
const names = (files: Iterable<string>): string[] => [...files].map((f) => path.relative(dir, f)).sort();
const ALL = ['art.gen/made.kdl', 'public/assets/dots/dots-0.png', 'public/assets/dots/pack.json', 'public/assets/models/made/ramp.glb'];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'made-'));
  mkdirSync(path.join(dir, 'public/assets'), { recursive: true });
  write('content/a.kdl', 'theme "default" accent="#ff8000"\nwedge "ramp"\ndot "spot"\npack "dots" pixels-per-metre=16\n');
  // It names what the makers make, which nothing knows until they have made it.
  write('content/b.kdl', 'prefab "ramp" {\n    art-model "ramp"\n}\n');
  made = 0;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('what makers make', () => {
  it('is written once, with records that the content can name', () => {
    const c = config([wedges, dots]);
    expect(names(writeMade(makeFiles(dir, c)!))).toEqual(ALL);
    expect(writeMade(makeFiles(dir, c)!)).toEqual([]);
    const { content, errors } = compileGame(dir, c);
    expect(errors).toEqual([]);
    expect(content!.kinds['model']!['ramp']).toMatchObject({ file: 'made/ramp.glb', height: 1 });
    expect(content!.kinds['sprite']).toHaveProperty('spot');
  });

  it('is checked for changed, missing and left-over files', () => {
    const c = config([wedges, dots]);
    writeMade(makeFiles(dir, c)!);
    write('content/a.kdl', 'theme "default" accent="#00ff00"\nwedge "ramp"\nwedge "step"\ndot "spot"\npack "dots" pixels-per-metre=16\n');
    write('public/assets/models/made/old.glb', 'x');
    const { changed, left } = madeStale(makeFiles(dir, c)!);
    expect(names(changed)).toEqual([...ALL, 'public/assets/models/made/step.glb'].filter((f) => !f.endsWith('.png')).sort());
    expect(names(left)).toEqual(['public/assets/models/made/old.glb']);
  });

  it('goes when its maker does', () => {
    writeMade(makeFiles(dir, config([wedges, dots]))!);
    writeMade(makeFiles(dir, config([wedges]))!);
    expect(existsSync(path.join(dir, 'public/assets/dots'))).toBe(false);
    writeMade(makeFiles(dir, config([]))!);
    expect(existsSync(path.join(dir, 'public/assets/models/made'))).toBe(false);
    expect(readFileSync(path.join(dir, 'art.gen/made.kdl'), 'utf8')).not.toContain('ramp');
  });

  it('is not made again while its record and look stay the same', () => {
    const cache: MadeCache = new Map();
    makeFiles(dir, config([wedges]), cache);
    makeFiles(dir, config([wedges]), cache);
    expect(made).toBe(1);
    write('content/a.kdl', 'theme "default" accent="#00ff00"\nwedge "ramp"\ndot "spot"\npack "dots" pixels-per-metre=16\n');
    makeFiles(dir, config([wedges]), cache);
    expect(made).toBe(2);
  });

  it('leaves a mistake in a record to the content check, and names the record when a maker fails', () => {
    write('content/a.kdl', 'wedge "ramp" tal=2\n');
    expect(makeFiles(dir, config([wedges]))).toBeUndefined();
    write('content/a.kdl', 'wedge "ramp" tall=0\n');
    expect(() => makeFiles(dir, config([wedges]))).toThrow('the maker of wedge "ramp" failed: a wedge needs a height');
  });

  it('needs a pack of its own, with a record', () => {
    write('content/a.kdl', 'dot "spot"\n');
    expect(() => makeFiles(dir, config([dots]))).toThrow('write pack "dots"');
    write('content/a.kdl', 'dot "spot"\npack "dots" pixels-per-metre=16\n');
    write('public/assets/dots/pack.json', '{"generator":"artgen"}');
    expect(() => makeFiles(dir, config([dots]))).toThrow('makers need a pack of their own');
  });

  it('writes nothing for a game that never had makers', () => {
    expect(makeFiles(dir, config([]))).toEqual({ files: new Map(), folders: expect.any(Array) });
  });
});
