// E9 tests in Node (docs/design/E9-audio.md section 6): the audio kinds, generated sounds, voice limits and variation,
// and the simulation parts that ask for sound. The page itself is covered by tests/accept/audio.spec.ts.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSim, defineEvent, defineSystem, t, type Plugin } from '../core/index.ts';
import { compileContent, findByName, loadContent, loadLevel } from '../content/index.ts';
import { compileOrThrow } from '../content/fixtures.ts';
import { formatError } from '../content/errors.ts';
import { scenePlugin } from '../scene/index.ts';
import { AUDIO_CONTENT } from '../content/dev/node.ts';
import { audioContent, AudioSettingsKind, CueKind, MusicKind, WAVES } from './kinds.ts';
import { MusicRequested, SoundOn, SoundRequested } from './sim/index.ts';
import { cueLength, renderCue, rms, samplesHash, type CueRecord, type SynthLayer } from './synth.ts';
import { VoicePool, variation } from './voices.ts';

const RATE = 44100;

const layer = (over: Partial<SynthLayer>): SynthLayer => ({
  wave: 'sine', pitch: 440, slide: 0, delay: 0, attack: 0.01, hold: 0, decay: 0.2, volume: 1, cutoff: 0, vibrato: 0,
  vibratoRate: 6, repeat: 1, gap: 0, ...over,
});
const cue = (...synth: SynthLayer[]): Pick<CueRecord, 'synth' | 'volume'> => ({ synth, volume: 1 });

// Appendix B's grunt, as written in the plan.
const GRUNT = cue(layer({ wave: 'noise', attack: 0.01, decay: 0.18, pitch: 180, slide: -60 }));

describe('generated sounds', () => {
  it('render to the same non-silent samples each time', () => {
    const a = renderCue('grunt', GRUNT, RATE);
    const b = renderCue('grunt', GRUNT, RATE);
    expect(a.length).toBe(Math.ceil(0.19 * RATE));
    expect(rms(a)).toBeGreaterThan(0.05);
    expect(b).toEqual(a);
    // Fixed, so a change to the synth that changes every game's sounds shows up here.
    expect(samplesHash(a)).toBe(GRUNT_HASH);
  });

  it('keep every wave within -1 to 1, and each is non-silent', () => {
    for (const wave of WAVES) {
      const s = renderCue(wave, cue(layer({ wave, volume: 3, cutoff: wave === 'saw' ? 3000 : 0 })), RATE);
      expect(s.every((v) => v >= -1 && v <= 1), wave).toBe(true);
      expect(rms(s), wave).toBeGreaterThan(0.05);
    }
  });

  it('seed noise from the cue id: two cues differ, one cue repeats', () => {
    const a = renderCue('a', GRUNT, RATE), b = renderCue('b', GRUNT, RATE);
    expect(samplesHash(a)).not.toBe(samplesHash(b));
    expect(samplesHash(renderCue('a', GRUNT, RATE))).toBe(samplesHash(a));
  });

  it('place delays and repeats in time, and are silent between them', () => {
    const c = cue(layer({ attack: 0.01, hold: 0.04, decay: 0.05, delay: 0.1, repeat: 3, gap: 0.1 }));
    expect(cueLength(c)).toBeCloseTo(0.1 + 3 * 0.1 + 2 * 0.1, 6);
    const s = renderCue('beeps', c, RATE);
    const at = (t0: number, t1: number) => rms(s.subarray(Math.round(t0 * RATE), Math.round(t1 * RATE)));
    expect(at(0, 0.1)).toBe(0);
    expect(at(0.11, 0.15)).toBeGreaterThan(0.3);
    expect(at(0.2, 0.3)).toBe(0);
    expect(at(0.31, 0.35)).toBeGreaterThan(0.3);
  });

  it('low-pass a square wave: less energy above the cutoff', () => {
    const plain = renderCue('sq', cue(layer({ wave: 'square', pitch: 2000 })), RATE);
    const soft = renderCue('sq', cue(layer({ wave: 'square', pitch: 2000, cutoff: 300 })), RATE);
    expect(rms(soft)).toBeLessThan(rms(plain) * 0.5);
  });
});

describe('voices', () => {
  it('stop the oldest of a cue past its limit, then the oldest of all past the total', () => {
    const pool = new VoicePool<string>();
    expect(pool.start('a', 'a1', 2, 3)).toEqual([]);
    expect(pool.start('a', 'a2', 2, 3)).toEqual([]);
    expect(pool.start('a', 'a3', 2, 3).map((v) => v.handle)).toEqual(['a1']);
    expect(pool.start('b', 'b1', 2, 3)).toEqual([]);
    expect(pool.start('c', 'c1', 2, 3).map((v) => v.handle)).toEqual(['a2']);
    expect(pool.voices.map((v) => v.handle)).toEqual(['a3', 'b1', 'c1']);
    pool.end('b1');
    expect(pool.count).toBe(2);
  });

  it('vary pitch and volume within their fractions', () => {
    let n = 0;
    const steps = [0, 0.5, 0.999, 0.25];
    const random = () => steps[n++ % steps.length]!;
    for (let i = 0; i < 8; i++) {
      const v = variation(random, 0.1, 0.2);
      expect(v.rate).toBeGreaterThanOrEqual(0.9);
      expect(v.rate).toBeLessThanOrEqual(1.1);
      expect(v.gain).toBeGreaterThanOrEqual(0.8);
      expect(v.gain).toBeLessThanOrEqual(1);
    }
    expect(variation(random, 0, 0)).toEqual({ rate: 1, gain: 1 });
  });
});

describe('audio kinds', () => {
  it('decode Appendix B\'s cue, music and settings', () => {
    const content = compileOrThrow({
      'audio.kdl': `
cue "grunt" bus="effects" spatial=#true {
    synth wave="noise" attack=0.01 decay=0.18 pitch=180 slide=-60
    vary pitch=0.1 volume=0.15
}
music "theme" cue="grunt" fade=2
audio-settings "default" voices=8
`,
    }, [audioContent]);
    const grunt = content.get(CueKind, 'grunt');
    expect(grunt).toMatchObject({ bus: 'effects', spatial: true, voices: 4, vary: { pitch: 0.1, volume: 0.15 } });
    expect(grunt.synth[0]).toEqual(layer({ wave: 'noise', attack: 0.01, decay: 0.18, pitch: 180, slide: -60 }));
    expect(samplesHash(renderCue('grunt', grunt, RATE))).toBe(GRUNT_HASH);
    expect(content.get(MusicKind, 'theme')).toMatchObject({ cue: 'grunt', file: '', loop: true, fade: 2 });
    expect(content.get(AudioSettingsKind, 'default')).toMatchObject({ voices: 8, sampleRate: 44100, captionTime: 2.5 });
  });

  it('reject a cue naming a missing caption text, and an unknown wave', () => {
    const result = compileContent([{ name: 'game', files: [{ path: 'content/audio.kdl', text: `
cue "a" caption="nope" {
    synth wave="sine"
}
cue "b" {
    synth wave="buzz"
}
` }] }], [audioContent]);
    const messages = result.errors.map(formatError).join('\n');
    expect(messages).toContain('"nope"');
    expect(messages).toContain('buzz');
  });

  it('the starter sounds compile, and each renders non-silent within -1 to 1', () => {
    const text = readFileSync(`${AUDIO_CONTENT}/audio.kdl`, 'utf8');
    const result = compileContent([{ name: 'engine-audio', files: [{ path: 'audio.kdl', text }] }], [audioContent]);
    expect(result.errors.map(formatError)).toEqual([]);
    const content = loadContent(result.content!);
    const ids = content.ids(CueKind);
    expect(ids.length).toBeGreaterThanOrEqual(12);
    for (const id of ids) {
      const s = renderCue(id, content.get(CueKind, id), RATE);
      expect(rms(s), id).toBeGreaterThan(0.01);
      expect(s.every((v) => Math.abs(v) <= 1), id).toBe(true);
    }
  });
});

describe('sound from the sim', () => {
  const Bumped = defineEvent('bumped', { who: t.entity() });
  const bump: Plugin = {
    name: 'bump',
    events: [Bumped],
    systems: [defineSystem({
      name: 'bump', stage: 'step',
      run(world) { if (world.tick === 2) world.emit(Bumped, { who: findByName(world, 'drum') }); },
    })],
  };
  const files = {
    'game.kdl': 'game title="Sounds"',
    'audio.kdl': `
cue "boom" {
    synth wave="noise" pitch=80
}
music "song" cue="boom"
`,
    'levels.kdl': `
prefab "drum" {
    sound-on "bumped" cue="boom"
}
level "hall" {
    spawn "drum" name="drum"
    on "level-loaded" {
        play-sound "boom" entity="drum"
        play-music "song" fade=3
    }
    on "bumped" {
        stop-music
    }
}
`,
  };

  it('play-sound and play-music raise their events; sound-on is data for the plugin', () => {
    const content = compileOrThrow(files, [scenePlugin, audioContent, bump]);
    const sim = createSim({ content, plugins: [audioContent, bump], seed: 1 });
    const heard: string[] = [];
    sim.on(SoundRequested, (e) => heard.push(`sound ${e.cue} ${e.entity === findByName(sim.world, 'drum')}`));
    sim.on(MusicRequested, (e) => heard.push(`music "${e.track}" ${e.fade}`));
    loadLevel(sim.world, 'hall');
    for (let i = 0; i < 4; i++) sim.tick();
    expect(heard).toEqual(['sound boom true', 'music "song" 3', 'music "" -1']);
    expect(sim.world.get(findByName(sim.world, 'drum'), SoundOn)).toEqual({ event: 'bumped', cue: 'boom' });
  });
});

const GRUNT_HASH = '4dbdc2d3';
