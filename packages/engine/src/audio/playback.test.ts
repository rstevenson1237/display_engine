// E18 tests in Node (docs/design/E18-sound-playback.md section 4): which sounds a level names, rendering them ahead of
// play, impulse responses, echo zones and the choice of looping sources. The page itself is covered by
// tests/accept/sound-playback.spec.ts.

import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createSim, defineComponent, defineKind, registerPlugins, t, type Plugin } from '../core/index.ts';
import { loadLevel } from '../content/index.ts';
import { compileOrThrow } from '../content/fixtures.ts';
import { GenCache } from '../procgen/cache.ts';
import { WorkerPool, type GenJob, type GenReply, type WorkerLike } from '../procgen/pool.ts';
import { serveGenerators } from '../procgen/serve.ts';
import { scenePlugin } from '../scene/index.ts';
import { SoundBank } from './bank.ts';
import { echoAt } from './echo.ts';
import { audioContent, CueKind, EchoKind } from './kinds.ts';
import { levelSounds } from './names.ts';
import { cueRequest, echoRequest, renderEcho, renderSound, soundKey, type SoundRequest } from './render.ts';
import { Sounds } from './sim/index.ts';
import { rms } from './synth.ts';
import { chooseLoops, type LoopCandidate } from './voices.ts';

const RATE = 8000;

// A kind and a component of a game's own, as a kit has: the walk must reach a cue through them with no code for them.
const Tool = defineKind('tool', { sound: t.ref('cue', '') });
const Holding = defineComponent('Holding', { tool: t.ref('tool') }, { args: ['tool'] });
// Found by listing, as kit-common's waves are: no field refers to it.
const Raid = defineKind('raid', { group: t.ref('prefab') });
const tools: Plugin = { name: 'tools', kinds: [Tool, Raid], components: [Holding] };
const plugins = [scenePlugin, audioContent, tools];

const cueNodes = (...ids: string[]): string => ids.map((id) => `cue "${id}" {\n    synth wave="sine"\n}\n`).join('');

const FILES = {
  'game.kdl': 'game title="Sounds"',
  'audio.kdl': `
${cueNodes('one', 'two', 'loop', 'child', 'over', 'ruled', 'later', 'sent', 'song', 'tool', 'spawned', 'added', 'far', 'raider', 'unused')}
music "tune" cue="song"
echo "cave" seconds=2
echo "unused" seconds=2
tool "horn" sound="tool"
raid "first" group="raider"
`,
  'levels.kdl': `
prefab "base" {
    sounds {
        on "level-loaded" "one"
        on "sound-requested" "two" field="entity"
        loop "loop"
    }
    holding "horn"
    child "part" {
        sound-on "level-loaded" cue="child"
    }
}
prefab "plain" {
    transform
}
prefab "late" {
    sound-on "level-loaded" cue="spawned"
}
prefab "place" {
    echo-zone "cave" {
        size 4 3 4
    }
}
prefab "raider" {
    sound-on "level-loaded" cue="raider"
}
prefab "distant" {
    sound-on "level-loaded" cue="far"
}
level "here" {
    spawn "base" name="base"
    spawn "place"
    spawn "plain" name="plain" {
        sound-on "level-loaded" cue="over"
    }
    on "level-loaded" {
        play-sound "ruled"
        play-music "tune"
        emit "sound-requested" cue="sent"
        after 1 {
            play-sound "later"
            spawn "late"
            add "plain" {
                sounds {
                    loop "added"
                }
            }
        }
        load-level "there"
    }
}
level "there" {
    spawn "distant"
}
`,
};
const content = compileOrThrow(FILES, plugins);

describe('the sounds a level names', () => {
  const registry = registerPlugins(plugins.concat(content.plugins as Plugin[]));

  it('are found through prefabs, children, overrides, rules, music and a game\'s own records', () => {
    const names = levelSounds(content, registry, 'here');
    expect([...names.cues].sort()).toEqual(
      ['added', 'child', 'later', 'loop', 'one', 'over', 'raider', 'ruled', 'sent', 'song', 'spawned', 'tool', 'two']);
    expect([...names.echoes]).toEqual(['cave']);
  });

  it('leave the next level\'s sounds to it', () => {
    expect([...levelSounds(content, registry, 'here').next]).toEqual(['there']);
    expect([...levelSounds(content, registry, 'there').cues]).toEqual(['far', 'raider']);
    expect(levelSounds(content, registry, 'nowhere').cues.size).toBe(0);
  });
});

/** A worker that answers through the engine's own `serveGenerators`, or fails every job. */
class FakeWorker implements WorkerLike {
  onmessage: ((event: { data: GenReply }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  readonly #fails: boolean;
  constructor(fails = false) { this.#fails = fails; }
  postMessage(job: GenJob): void {
    const scope = {
      onmessage: null as ((e: { data: GenJob }) => void) | null,
      postMessage: (r: GenReply) => queueMicrotask(() => this.onmessage?.({ data: r })),
    };
    serveGenerators([], scope);
    if (this.#fails) scope.postMessage({ key: job.key, error: 'no' });
    else scope.onmessage!({ data: structuredClone(job) });
  }
  terminate(): void {}
}

interface Made { channels: Float32Array[]; rate: number }
const makeBank = (cache: GenCache, fails = false) => {
  const warnings: string[] = [];
  const pool = new WorkerPool(() => new FakeWorker(fails), 1);
  const bank = new SoundBank<Made>({
    make: (channels, rate) => ({ channels: channels.map((c) => c.slice()), rate }), pool: () => pool, cache,
    warn: (_k, m) => warnings.push(m),
  });
  return { bank, warnings };
};
const cue = (id: string): SoundRequest => cueRequest(id, content.get(CueKind, id), RATE);
const cave = echoRequest('cave', content.get(EchoKind, 'cave'), RATE);

describe('rendering ahead of play', () => {
  it('renders in a worker, then finds the same samples in the cache', async () => {
    const cache = new GenCache({ storage: undefined });
    const first = makeBank(cache).bank;
    const progress: number[] = [];
    await first.prepare([cue('one'), cave], (done) => progress.push(done));
    expect(progress).toEqual([0, 1, 2]);
    expect(first.stats()).toEqual({ buffers: 2, rendered: 2, cached: 0, failed: 0, late: [] });
    const made = first.get(cue('one'));
    expect(made.channels).toEqual([renderSound(cue('one'))]);
    expect(first.get(cave).channels).toHaveLength(2);

    const second = makeBank(cache).bank;
    await second.prepare([cue('one'), cave]);
    expect(second.stats()).toMatchObject({ rendered: 0, cached: 2, late: [] });
    expect(second.get(cue('one'))).toEqual(made);
  });

  it('renders on the page what a worker fails on, and says so once for each', async () => {
    const { bank, warnings } = makeBank(new GenCache({ storage: undefined }), true);
    await bank.prepare([cue('one')]);
    expect(bank.stats()).toMatchObject({ buffers: 1, failed: 1, late: [] });
    expect(warnings[0]).toContain('cue "one" did not render in a worker');
  });

  it('plays what nobody prepared, and lists it as late', () => {
    const { bank } = makeBank(new GenCache({ storage: undefined }));
    expect(rms(bank.get(cue('two')).channels[0]!)).toBeGreaterThan(0.05);
    bank.get(cue('two'));
    expect(bank.stats()).toMatchObject({ buffers: 1, late: ['two'] });
  });

  it('drops what is no longer wanted, even when it arrives later', async () => {
    const { bank } = makeBank(new GenCache({ storage: undefined }));
    await bank.prepare([cue('one'), cue('two')]);
    bank.keep([cue('two')]);
    expect(bank.stats().buffers).toBe(1);
    const coming = bank.prepare([cue('loop')]);
    bank.keep([]);
    await coming;
    expect(bank.stats().buffers).toBe(0);
  });

  it('keys a sound by what it renders from', () => {
    const record = content.get(CueKind, 'one');
    expect(soundKey(cueRequest('one', { ...record, volume: 0.5 }, RATE))).not.toBe(soundKey(cue('one')));
    expect(soundKey(cueRequest('two', record, RATE))).not.toBe(soundKey(cue('one')));
    expect(soundKey(cueRequest('one', { ...record, far: 99 } as typeof record, RATE))).toBe(soundKey(cue('one')));
  });
});

describe('echo', () => {
  it('is the same each time, silent until its delay, fades, and differs from side to side', () => {
    const echo = { seconds: 1, delay: 0.05, cutoff: 3000 };
    const s = renderEcho('x', echo, RATE);
    expect(renderEcho('x', echo, RATE)).toEqual(s);
    const side = s.length / 2;
    expect(side).toBe(1.05 * RATE);
    const left = s.subarray(0, side), right = s.subarray(side);
    expect(left).not.toEqual(right);
    for (const c of [left, right]) {
      expect(rms(c.subarray(0, 0.05 * RATE))).toBe(0);
      const early = rms(c.subarray(0.05 * RATE, 0.15 * RATE)), late = rms(c.subarray(0.95 * RATE));
      expect(early).toBeGreaterThan(0.05);
      // 60 dB in a second is 54 dB from the first tenth to the last: a factor of 500.
      expect(early / late).toBeGreaterThan(300);
      expect(early / late).toBeLessThan(800);
    }
  });

  it('comes from the smallest zone around the listener, which turns with its entity', () => {
    const zones = compileOrThrow({
      'game.kdl': 'game title="Zones"',
      'zones.kdl': `
echo "open"
echo "hall"
echo "nook"
prefab "everywhere" {
    echo-zone "open"
}
prefab "hall" {
    echo-zone "hall" {
        size 10 4 2
    }
}
prefab "nook" {
    echo-zone "nook" {
        size 1 1 1
    }
}
level "all" {
    spawn "everywhere"
    spawn "nook" {
        at 10 0 0
    }
    spawn "hall" name="hall" {
        at 10 0 0
        facing 90
    }
}
level "none" {
}
`,
    }, plugins);
    const sim = createSim({ content: zones, plugins, seed: 1 });
    loadLevel(sim.world, 'all');
    const at = (x: number, y: number, z: number) => echoAt(sim.world, new Vector3(x, y, z));
    expect(at(0, 1, 0)).toBe('open');
    expect(at(10, 0.5, 0)).toBe('nook');
    expect(at(10, 2, 4)).toBe('hall'); // Turned by 90 degrees, its long side runs along z.
    expect(at(14, 2, 0)).toBe('open');
    expect(at(10, 5, 0)).toBe('open');
    expect(at(10, -0.5, 0)).toBe('open');
    loadLevel(sim.world, 'none');
    expect(at(0, 1, 0)).toBeNull();
  });
});

describe('looping sources', () => {
  const at = (key: string, cueId: string, distance: number, playing = false): LoopCandidate => ({ key, cue: cueId, distance, playing });

  it('sound nearest first, within each cue\'s limit and the limit of all', () => {
    const list = [at('a', 'fire', 9), at('b', 'fire', 1), at('c', 'fire', 5), at('d', 'wind', 20), at('e', 'hum', 2)];
    expect([...chooseLoops(list, () => 2, 8)].sort()).toEqual(['b', 'c', 'd', 'e']);
    expect([...chooseLoops(list, () => 2, 2)].sort()).toEqual(['b', 'e']);
  });

  it('keep their voice until another is clearly nearer', () => {
    const one = () => 1;
    expect([...chooseLoops([at('a', 'fire', 5, true), at('b', 'fire', 4.8)], one, 8)]).toEqual(['a']);
    expect([...chooseLoops([at('a', 'fire', 5, true), at('b', 'fire', 4)], one, 8)]).toEqual(['b']);
  });

  it('are data that a save keeps', () => {
    const sim = createSim({ content, plugins, seed: 1 });
    loadLevel(sim.world, 'here');
    const saved = sim.snapshot();
    const again = createSim({ content, plugins, seed: 1 });
    again.restore(saved);
    const [e] = again.world.query(Sounds).entities();
    expect(again.world.get(e!, Sounds)).toEqual({
      on: [
        { event: 'level-loaded', cue: 'one', field: '', at: '' },
        { event: 'sound-requested', cue: 'two', field: 'entity', at: '' },
      ],
      loop: ['loop'],
    });
  });
});
