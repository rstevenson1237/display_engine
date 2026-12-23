# soundgen: handoff for image_tools packages S1 to S3

- **Purpose:** Give everything needed to build a sound and music generator in `image_tools`, with no other document, and
  fix what the game engine relies on from it.
- **For:** The sessions that build S1 to S3 in `image_tools`, in a project that has no access to the engine's repo.
- **Version:** 1, 2026-12-22. Written against `image_tools` at commit `a32fa50` (release `artgen-v0.15.0`).
- **Source:** The engine repo, `rstevenson1237/display_engine`. Its plan (`docs/PLAN.md`) holds the engine's half, phases
  E18 to E20. Where the two differ on the interface in Part D, this document wins.
- **Status:** Built, and released 2026-12-23 as `soundgen` 0.1.0 in `artgen-v0.16.0`. image_tools' copy, its
  `docs/SOUNDGEN.md`, adds what was built and where it differs; [the audit](../findings/artgen-v0.16.0.md) sums it up.

## Contents

- [Part S. Start here](#part-s-start-here)
- [Part A. S1: the library and sound effects](#part-a-s1-the-library-and-sound-effects)
- [Part B. S2: music](#part-b-s2-music)
- [Part C. S3: checks and export](#part-c-s3-checks-and-export)
- [Part D. The engine-facing contract](#part-d-the-engine-facing-contract)
- [Part E. Decisions, open points and the release checklist](#part-e-decisions-open-points-and-the-release-checklist)
- [Appendix. The prototype](#appendix-the-prototype)

## Part S. Start here

### S.1. What you are building

`soundgen` is a library that turns a plain description of a sound or a tune into audio samples. A game's designer writes
the description in KDL (a small document language). The game engine reads the KDL, passes the description as a plain
object with a seed, and plays the samples that come back. The library never sees KDL, a file or a browser.

It has three packages of work, shipped as **one** release:

| Package | Builds | Needs | Rough size |
|---|---|---|---|
| S1 | The library, its key, five sound blocks, materials, style and variants | Nothing | M |
| S2 | Tunes: instruments, chords, patterns and layers that play in step | S1 | M |
| S3 | Automatic checks, frequency pictures and a command that writes WAV files | S1. Its tune checks need S2 | S–M |

Sizes follow the artgen plans: S is about one session, M two or three. They are guesses.

### S.2. The engine, as far as soundgen needs to know it

- **It is a TypeScript package on three.js** that runs games in the browser. The same game rules also run in Node.
- **Sound never affects the game.** The rules raise events, and the audio module plays sounds for them. A late or missing
  sound changes nothing.
- **Sounds are made while a level loads**, in background workers, and cached in the browser by key.
- **The engine plays; soundgen computes.** Volume, 3D position, echo by place, voice limits, captions and fading between
  music layers all belong to the engine.
- **It already has a simple synthesiser** with five waves, an envelope and a low-pass filter. Its fields are the `tone`
  block in A.4, so existing sounds can move over unchanged in meaning.

### S.3. How to run the work

1. Copy this document into `image_tools` as `docs/SOUNDGEN.md`, and check its claims about the repo against the current
   commit.
2. Build S1, S2, then S3, each to its accept list. Keep the standing guards green: `npm run check`, `npm test`,
   `check:packages`, `test:packages`, the strict boundary lint, the bench hashes and the consumer fixtures. No artgen
   output changes.
3. After each package, record what was built, where it differs and what was not done, as the other design notes do.
4. **Do not tag a release between packages.** The repo owner chose one release for effects and music together.
5. **A session cannot hear.** Use the checks and frequency pictures to find faults, and never report that a sound is
   good. The repo owner judges that by listening.

### S.4. Words used here

| Word | Meaning |
|---|---|
| Sample | One number from -1 to 1. A second of sound is 44,100 of them |
| Block | One sound-making part of a sound: `strike`, `scatter`, `scrape`, `flow` or `tone` |
| Mode | One of the tones a struck object rings at, with its own loudness and length |
| Variant | A numbered version of one sound, so repeats differ |
| Tune, layer | A piece of music, and one of the parts that play together in it |
| Style | Settings shared by all of one game's sounds, as the art direction is for art |
| Key | A hash of everything that decides the samples |
| Seam | The point where a loop's end meets its start |

## Part A. S1: the library and sound effects

### A.1. The package

- **Name and place:** `soundgen`, in `packages/soundgen`. It is a new layer beside `imagekit` in
  `scripts/check-boundaries.mjs`. It may import `primitives` only, and only interfaces may import it.
- **Form:** one ES module with no imports, attached to the release as `soundgen-<version>.tgz` by `pack:libs`.
- **Version:** its own line, starting at 0.1.0, as `artgen-mapgen` has.
- **Limits:** no Node built-ins, page objects, Web Audio, `Math.random`, `Date`, files or network.
- **Size budget:** 60 KB minified. A test fails the build above that.
- **Constants:** `VERSION`, and `GENERATION`, a whole number that rises only when the samples for an unchanged request can
  change. It starts at 1.

### A.2. The calls

```ts
export interface RenderOptions {
  /** A 32-bit unsigned integer. Default 1. */
  seed?: number;
  /** 0 to spec.variants - 1. Sounds only. Default 0. */
  variant?: number;
  /** Samples per second. Default 44100. */
  rate?: number;
}

export interface SoundResult {
  key: string;
  rate: number;
  /** Mono, each from -1 to 1, in a buffer of its own so a worker can transfer it. */
  samples: Float32Array<ArrayBuffer>;
  /** True when the samples join end to start. */
  loop: boolean;
}

export interface TuneResult {
  key: string;
  rate: number;
  /** Every layer has the same number of samples and joins end to start. */
  layers: { id: string; from: string; pan: number; samples: Float32Array<ArrayBuffer> }[];
}

export function renderSound(spec: SoundSpec, style?: StyleSpec, options?: RenderOptions): SoundResult;
export function renderTune(spec: TuneSpec, style?: StyleSpec, options?: Omit<RenderOptions, 'variant'>): TuneResult;
export function soundKey(spec: SoundSpec, style?: StyleSpec, options?: RenderOptions): string;
export function tuneKey(spec: TuneSpec, style?: StyleSpec, options?: Omit<RenderOptions, 'variant'>): string;

/** Every field of every spec as data: name, type, default, allowed range or values, and one line of help. */
export const FIELDS: SpecFields;
```

- The calls are plain functions that return when done. The caller runs them in a worker.
- A bad spec throws an `Error` whose message names the field, the value and what is allowed. An unknown field is an error,
  so a misspelling is never silent.
- `FIELDS` is the one source of defaults and ranges. The library fills specs from it, and the engine tests its KDL
  against it.

### A.3. The key and the seeds

The key is 16 hexadecimal digits: the FNV-1a 64-bit hash, over UTF-8, of these parts joined by a zero byte.

1. `GENERATION`
2. `sound` or `tune`
3. the spec as JSON with keys sorted, after defaults are filled in
4. the style, the same way
5. the seed
6. the variant (0 for a tune)
7. the rate

`fnv1a64` and `sortedJson` exist in `packages/artgen-generate/src/key.ts`. Move them to `artgen-primitives` and have both
packages import them. To check the hashing alone: the parts `1`, `sound`, `{"a":"x","b":2}`, `{}`, `7`, `0`, `44100` give
`5c89c8049d19c80c`, and with `tune` in place of `sound` they give `e2baddc67f26ba6b`.

**Random numbers.** Use Mulberry32, as the prototype does. Each block has its own stream, seeded with the FNV-1a 32-bit
hash of `<seed>/<variant>/<block index>`; a tune's layers use `<seed>/tune/<layer id>`. Changing one block then leaves the
others as they were. For reference, `7/0/0` hashes to 1420893118.

**Same samples everywhere.** The same key must give the same samples in Node and in every browser. JavaScript
promises exact results for `+ - * /`, `Math.floor`, `Math.abs`, `Math.min`, `Math.max`, `Math.round` and `Math.imul`, but
not for functions such as `Math.sin`. So `Math.sin`, `cos`, `exp`, `pow`, `log` and the `**` operator are banned in this package, by a lint rule
or a test that searches the source. The appendix has replacements for sine and exponential built from allowed
operations. The engine met this problem before: Node 22 and Chromium 158 rounded some of these functions differently.
The prototype's `drum` still uses `**`, which the rule forbids.

### A.4. The sound spec

```ts
export interface SoundSpec {
  /** Played together, each after its own delay. At least one. */
  blocks: Block[];
  /** Default 1, at most 16. */
  variants?: number;
  /** Seconds of loop. 0 (the default) for a sound that ends. */
  loop?: number;
  /** Loudness target in dB: the loudest 50 ms. Default -14. */
  level?: number;
}
```

Every block has `kind`, `delay` (s, 0), `gain` (1) and `vary` (0 to 1, default 0.3: how much variants differ).

| Kind | Fields, with defaults | How it is made |
|---|---|---|
| `strike` | `material` (required), `size` (1), `pitch` (Hz, 0: from the size), `force` (1), `damp` (1: a ring time multiplier) | A short contact pulse drives the material's modes. A 12 ms burst of noise adds the contact itself |
| `scatter` | `material` (required), `count` (30), `over` (s, 0.3), `size` (0.1), `spread` (0.5: the range of sizes), `force` (0.5), `fall` (0.5: how much later pieces fade) | Many strikes at random times, bunched toward the start |
| `scrape` | `material` (required), `length` (s, 1), `size` (0.4), `rate` (Hz, 40), `peak` (Hz, 110: the rate halfway through), `force` (0.5) | Strikes that follow each other at a rate that rises and falls, with small random gaps |
| `flow` | `length` (s, 1), `low` and `high` (Hz, 200 and 800), `sway` (0.5), `sway-rate` (Hz, 0.3), `attack` and `decay` (s, 0.05 and 0.3) | Noise through a band filter whose centre and loudness move |
| `tone` | `wave` (`sine`, `square`, `triangle`, `saw`, `noise`), `pitch` (440), `slide` (0), `attack` (0.01), `hold` (0), `decay` (0.2), `cutoff` (0: none), `vibrato` (0), `vibrato-rate` (6), `repeat` (1), `gap` (0) | The engine's existing synthesiser layer. `slide` is Hz added over the layer. The envelope is a straight rise, a hold, then `(1 - x)²` |

A block needs a length limit: a sound longer than 30 seconds is an error.

**Starting values for materials.** Each mode is ratio to the base pitch, loudness, and seconds to fall by 60 dB. The base
pitch of a body is the material's pitch divided by `size`. These come from the prototype and are there to be tuned.

| Material | Pitch at size 1 | Hardness | Modes |
|---|---|---|---|
| `metal` | 560 | 0.9 | 1, 1, 1.4 · 2.76, 0.7, 1.1 · 5.4, 0.55, 0.8 · 8.93, 0.4, 0.55 · 13.34, 0.25, 0.35 · 18.6, 0.15, 0.22 |
| `wood` | 220 | 0.45 | 1, 1, 0.11 · 2.57, 0.5, 0.07 · 4.95, 0.3, 0.045 · 7.1, 0.15, 0.03 |
| `stone` | 190 | 0.8 | 1, 1, 0.05 · 1.83, 0.7, 0.04 · 3.1, 0.6, 0.03 · 4.7, 0.4, 0.02 · 6.9, 0.25, 0.015 |
| `glass` | 900 | 1 | 1, 0.8, 0.7 · 2.32, 1, 0.55 · 4.25, 0.7, 0.4 · 6.63, 0.5, 0.28 · 9.38, 0.35, 0.2 |

S1 also adds `bone`, `cloth`, `flesh`, `dirt` and `ice`. `cloth`, `flesh` and `dirt` barely ring, so they are mostly contact
noise. Skip any mode above 45% of the sample rate, since it would fold back as a false tone.

**What the prototype got wrong,** so that S1 does not repeat it:

- Six variants of the wooden crate were nearly the same sound (0.989 similarity on the measure in C.1). Its main mode
  barely moved. `vary` must change mode pitches, their loudness and the contact, not only small details.
- It set each sound's highest peak to a fixed value. Loudness then varied by about 10 dB between sounds. Use `level`.
- The door creak had a constant offset of 0.02. Remove anything below 20 Hz from every finished sound.

### A.5. Finishing and style

Finish every sound in this order: sum the blocks, apply the style, remove offset below 20 Hz, scale to `level`, then turn
the whole sound down if its peak passes 0.89 (-1 dB). Never clip or limit. For a sound that ends, fade the last 2 ms to
zero. For a loop, let tails wrap from the end to the start.

```ts
export interface StyleSpec {
  /** 0 dark to 1 bright, default 0.5: tilts the balance of high to low by up to 6 dB each way. */
  brightness?: number;
  /** 0 clean to 1 rough, default 0.3: more contact noise and looser mode tuning. */
  roughness?: number;
  /** Multiplies ring times. Default 1. */
  ring?: number;
  /** For tunes. Defaults 'C' and 'major'. */
  key?: string;
  scale?: 'major' | 'minor' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'harmonic-minor' | 'minor-pentatonic' | 'major-pentatonic';
  /** Echo mixed into tunes, 0 to 1. Default 0.3. Sounds stay dry: the engine adds the echo of a place. */
  echo?: number;
}
```

### A.6. Accept for S1

1. The standing guards stay green, and the built file passes a bundle test for imports, banned maths and size.
2. A bench set of at least 24 sounds covers every block and material. Stored hashes of their raw sample bytes match in
   Node **and** in headless Chromium.
3. A stored table of requests and keys does not change.
4. Every field in `FIELDS` has a test that a bad value is refused with its name in the message.
5. Changing block 2 of a sound leaves block 1's samples unchanged before finishing.
6. All six variants of each bench sound with `variants=6` pass the similarity check in C.1.
7. In Chromium, no bench sound under 2 seconds takes more than 50 ms on the CI machine.

## Part B. S2: music

### B.1. The tune spec

```ts
export interface TuneSpec {
  /** Beats a minute. Default 90. */
  tempo?: number;
  /** Default 4. */
  beats?: number;
  /** Default 8. The whole tune may last at most 60 seconds. */
  bars?: number;
  /** One chord a bar, repeated to fill the bars: roman numerals, lower case for minor. Default 'I'. */
  chords?: string;
  /** Default -18: the loudness of all layers together, as the loudest 400 ms. */
  level?: number;
  /** One to eight. */
  layers: LayerSpec[];
}

export interface LayerSpec {
  id: string;
  /** The intensity this layer joins at. The library passes it through and gives it no meaning. */
  from?: string;
  instrument: 'pad' | 'pluck' | 'bass' | 'bell' | 'lead' | 'drone' | 'drum' | 'shaker';
  /** One bar of equal steps: `x` a note, `X` a louder note, `.` a rest. Default 'x': one note a bar. */
  pattern?: string;
  /** 'root', 'chord', 'scale', or degrees such as '1 3 5 . 8'. Default 'chord'. */
  notes?: string;
  /** Default 4. Octave 4 holds middle C. */
  octave?: number;
  gain?: number;
  /** -1 left to 1 right. Returned to the engine, not applied. */
  pan?: number;
}
```

- `root` plays the chord's lowest note and `chord` plays all its notes. `scale` picks notes from the scale with the
  layer's random stream, keeps each step within a fourth of the last, and lands on a chord note on the first beat.
- Degrees count up the scale from the key, take one per `x`, and repeat. A `.` among them rests.
- `drum` and `shaker` ignore `notes`.

**A worked example.** This spec is close to the piece the prototype plays:

```json
{ "tempo": 84, "bars": 8, "chords": "i VI iv v",
  "layers": [
    { "id": "pad", "from": "calm", "instrument": "pad", "octave": 3 },
    { "id": "lute", "from": "explore", "instrument": "pluck", "pattern": "x.xx.x.x", "notes": "scale", "octave": 4 },
    { "id": "drums", "from": "fight", "instrument": "drum", "pattern": "x..xx..x" } ] }
```

It lasts 22.857 seconds in the style `{ "key": "D", "scale": "minor" }`. The prototype's bass notes
follow a slightly different set of chords.

### B.2. Instruments

The prototype has working starts for `pad` (three detuned saws through a low-pass), `pluck` (a noise burst in a tuned
delay line, the Karplus-Strong method) and `drum` (a falling sine). Build `bass` and `lead` from filtered saws, `bell`
from the `glass` or `metal` modes, `drone` from a long pad with slow movement, and `shaker` from filtered noise.

Two faults to fix: a delay line has a whole number of samples, so high `pluck` notes go out of tune, and need a
fractional delay. `pluck` notes also start at full strength, which clicks, and need a 1 ms rise.

### B.3. Layers that stay in step

These rules let a game fade layers in and out without the tune restarting:

1. Every layer has exactly `round(bars × beats × 60 / tempo × rate)` samples. Place each note from its own exact time, so
   rounding never adds up.
2. A note or echo that passes the end wraps to the start. Run the echo over the loop twice and keep the second pass, as
   the prototype does.
3. All layers are scaled by **one** gain, worked out from all of them together, so the balance the designer set survives
   and the full mix never clips. The echo is the same for every layer.
4. Adding, removing or changing a layer leaves the notes of the others unchanged. Only the shared gain may differ.

### B.4. Accept for S2

1. A bench set of at least six tunes covers every instrument and scale. Hashes match in Node and in Chromium.
2. Every layer of a tune has the same length, and every layer passes the seam check in C.1.
3. The sum of all layers at gain 1 stays at or under 0.89.
4. Notes are within 5 cents of their pitch from C2 to C6, measured on `pluck`, `bass` and `lead`.
5. Rule 4 of B.3 holds, compared before the shared gain.
6. In Chromium, a 23-second tune of three layers takes under 1 second on the CI machine.

## Part C. S3: checks and export

### C.1. The checks

`checkSound(spec, style)` renders every variant, and `checkTune(spec, style)` every layer. Both return the repo's own
`Check[]` type (`id`, `status`, `detail`). They ship in the library, so the engine's listening page can show them.

| Check | Fails when | Seen in the prototype |
|---|---|---|
| `silent` | The loudest 50 ms is under -50 dB | -9.5 to -19.7 dB |
| `clipped` | Any sample passes 0.891, or is not a number | Highest 0.8 |
| `level` | Loudness is more than 1 dB from the target, unless the peak limit held it down, which is a `flag` | No target existed |
| `offset` | The average is over 0.005 from zero | The creak failed, at 0.02 |
| `ends` | A sound that ends has a last millisecond above 0.001 | All passed |
| `seam` | A loop's last-to-first jump is larger than any jump inside it | See below |
| `variants` | Any two variants have a similarity over 0.97 | The crate failed, at 0.989 |

- **Similarity** is the highest normalised cross-correlation over shifts up to 5 ms, from 0 (unrelated) to 1 (the same).
- **The seam compares with the largest jump,** not a typical one. A note that starts on the first beat makes a real jump
  at the seam, 4 to 5 times a typical one in the prototype, and is not a fault.
- The limits are starting values. Change one only with a note of the sound that showed it was wrong.

### C.2. Export and pictures

`soundgen <spec.json> --out <dir>` is a command in the CLI package, registered as an operation like the others. The file
holds `{ "style": …, "sounds": { "<id>": … }, "tunes": { "<id>": … } }`. The seed of each is the FNV-1a 32-bit hash of its
id, as the engine uses. For each entry it writes:

- `<id>.<variant>.wav`, 16-bit mono, and for tunes one file a layer plus `<id>.mix.wav`;
- `<id>.png`: the waveform above a frequency picture, time across, 40 Hz to 16 kHz upward on a log scale;
- one line a check in the terminal, and `report.json`. The command exits 1 if any check fails.

The picture is how a session inspects a sound. A metal hit shows long level lines. Wood stops short. Gravel shows many
thin columns. A pitch slide shows a slope.

WAV files are for listening. Nothing in a game loads them, and they are not committed.

### C.3. Accept for S3

1. For each check, a deliberately broken sound fails that check, and the bench sounds and tunes pass all of them.
2. The command's WAV samples equal the library's samples rounded to 16 bits.
3. The operation appears in `OPERATIONS.md`, with its reason for not being an MCP tool or with one.

## Part D. The engine-facing contract

| Interface | May change only |
|---|---|
| `renderSound`, `renderTune`, `soundKey`, `tuneKey`, `checkSound`, `checkTune` and their types | With a major version (a minor one before 1.0). Adding an optional field is not a change |
| `FIELDS`: names, types, defaults, ranges | Adding an entry is allowed. Changing a default raises `GENERATION` |
| The key's parts and their order | Never without raising `GENERATION` |
| Same key, same samples in Node and every browser | Never |
| Mono samples in their own buffers. Equal-length layers that loop | Never |
| `from` and `pan` are passed through unchanged | Never |

How the engine will call it, so that tests can match:

1. Its content build turns each KDL `sound`, `tune` and `sound-style` node into a spec, one field to one field. In KDL a
   block is a child node named by its kind. A test compares the KDL fields with `FIELDS`.
2. When a level loads, it works out keys on the main thread, looks them up in its cache, and sends misses to workers.
3. The seed is the FNV-1a 32-bit hash of the sound's or tune's id. `sword-hit` gives 1022581974.
4. It picks a variant for each play and never the same one twice running.
5. If a call throws, that sound is silent, one warning names it, and its caption still shows.

The engine does not need speech, sound recordings, MIDI, a KDL reader, or anything that plays audio.

## Part E. Decisions, open points and the release checklist

### E.1. Decisions

| Decision | Chosen | By |
|---|---|---|
| Where the generator lives | `image_tools`, with the KDL, playback and listening page in the engine | The repo owner, 2026-12-22 |
| Releases | One, with sound effects and music together | The repo owner, 2026-12-22 |
| Recipes are data, not modules as in artgen | Data. Everything stays tunable in KDL, and no code is loaded | This design |
| Samples computed in plain TypeScript, not by Web Audio | Browsers give different samples for the same Web Audio graph, and Node has none | This design |
| No existing music tool inside | Strudel, the closest, is AGPL. Both repos ship under MIT | This design |

### E.2. Open points

| Point | Where it is decided |
|---|---|
| Whether the sounds are good enough | The repo owner, by listening to the S3 export before the release |
| Whether music needs a second section or a melody line written by hand | After the first game uses a tune |
| Creature voices | Not planned. They suit this method poorly |

### E.3. Release checklist

1. Every accept list passes, and each package's "Built" section is written.
2. The repo owner has listened to the exported bench set, and their notes are answered.
3. The release has `soundgen-0.1.0.tgz` attached, and `npm install` of its URL works in an empty project.
4. The changelog names `soundgen` and its version, and says that artgen's output did not change.
5. The README has a short section on `soundgen`.

## Appendix. The prototype

This is the throwaway code behind the numbers above. It is a reference for the methods, not a base to build on: its names,
levels and seeds differ from this design. Nine sounds gave identical samples in Node 22 and Chromium 159. In Chromium the
effects took 1 to 11 ms, a 6-second wind loop 33 ms, and each 22.9-second mix 117 to 167 ms, in single runs on a cloud
machine.

```js
// Prototype sound generator: pure arithmetic after set-up, seeded noise, mono Float32Array out.
// m = {sin, cos, exp}: the maths used, so Node and Chromium can be compared.
export const RATE = 44100;
export function rng(seed){let a=seed>>>0;return()=>{a=(a+0x6d2b79f5)>>>0;let x=a;x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);return((x^(x>>>14))>>>0)/4294967296;};}
const PI2=2*Math.PI;
export const builtin={sin:Math.sin,cos:Math.cos,exp:Math.exp};
// exact-everywhere versions: only + - * / and floor
const psin=x=>{x-=PI2*Math.floor(x/PI2+0.5);if(x>Math.PI/2)x=Math.PI-x;else if(x<-Math.PI/2)x=-Math.PI-x;const y=x*x;return x*(1+y*(-1/6+y*(1/120+y*(-1/5040+y*(1/362880+y*(-1/39916800+y/6227020800))))));};
const pexp=x=>{const n=Math.floor(x/16)===0&&x>=0&&x<0.5?0:Math.max(0,Math.ceil(Math.abs(x)*2));let k=0,s=1;while(s<n){s*=2;k++;}const r=x/s;let v=1+r*(1+r/2*(1+r/3*(1+r/4*(1+r/5*(1+r/6*(1+r/7*(1+r/8)))))));for(let i=0;i<k;i++)v*=v;return v;};
export const portable={sin:psin,cos:x=>psin(x+Math.PI/2),exp:pexp};

// Mode tables: [ratio, gain, ring seconds]
export const MATERIALS={
  metal:{modes:[[1,1,1.4],[2.76,.7,1.1],[5.4,.55,.8],[8.93,.4,.55],[13.34,.25,.35],[18.6,.15,.22]],hard:.9},
  wood:{modes:[[1,1,.11],[2.57,.5,.07],[4.95,.3,.045],[7.1,.15,.03]],hard:.45},
  stone:{modes:[[1,1,.05],[1.83,.7,.04],[3.1,.6,.03],[4.7,.4,.02],[6.9,.25,.015]],hard:.8},
  glass:{modes:[[1,.8,.7],[2.32,1,.55],[4.25,.7,.4],[6.63,.5,.28],[9.38,.35,.2]],hard:1},
};
const buf=s=>new Float32Array(Math.ceil(s*RATE));
function lowpass(b,hz,m){const k=1-m.exp(-PI2*hz/RATE);let y=0;for(let i=0;i<b.length;i++){y+=k*(b[i]-y);b[i]=y;}return b;}
function highpass(b,hz,m){const k=1-m.exp(-PI2*hz/RATE);let y=0;for(let i=0;i<b.length;i++){y+=k*(b[i]-y);b[i]-=y;}return b;}
function norm(b,peak=.8){let p=0;for(const v of b)p=Math.max(p,Math.abs(v));if(p>0)for(let i=0;i<b.length;i++)b[i]*=peak/p;return b;}
/** Strike a body: a contact burst through ringing modes. */
export function strike(out,at,{material,pitch,force=1,damp=1,spread=.03},r,m){
  const M=MATERIALS[material];const start=Math.round(at*RATE);
  for(const[ratio,g,ring]of M.modes){
    const f=pitch*ratio*(1+(r()*2-1)*spread);if(f>RATE*.45)continue;
    const w=PI2*f/RATE,d=m.exp(-6.9/(ring*damp*RATE));
    const c=2*d*m.cos(w),d2=d*d;let y1=0,y2=0;
    const n=Math.min(out.length-start,Math.ceil(ring*damp*RATE*1.1));
    const contact=Math.max(2,Math.round((1.05-M.hard)*.004*RATE));const s=m.sin(w);
    for(let i=0;i<n;i++){const x=i<contact?(1-Math.abs(2*i/contact-1))*s*4/contact*(.75+.5*r()):0;const y=x+c*y1-d2*y2;y2=y1;y1=y;out[start+i]+=y*g*force*(.8+.4*0);}
  }
  const bl=Math.round(.012*RATE);let lp=0;for(let i=0;i<bl&&start+i<out.length;i++){lp+=M.hard*((r()*2-1)-lp);out[start+i]+=lp*force*.35*(1-i/bl)*(1-i/bl);}
}
export const SOUNDS={
  'sword-hit':(r,m)=>{const b=buf(1.5);strike(b,0,{material:'metal',pitch:620,force:1,damp:.75},r,m);strike(b,.004,{material:'metal',pitch:1130,force:.6,damp:.5},r,m);strike(b,.03+r()*.015,{material:'metal',pitch:890,force:.25,damp:.5},r,m);return norm(b);},
  'crate-hit':(r,m)=>{const b=buf(.5);strike(b,0,{material:'wood',pitch:140,force:1,damp:1.4},r,m);strike(b,.006,{material:'wood',pitch:310,force:.6},r,m);for(let i=0;i<5;i++)strike(b,.03+r()*.12,{material:'wood',pitch:400+r()*700,force:.08+.12*r()},r,m);return norm(b);},
  'step-stone':(r,m)=>{const b=buf(.3);strike(b,0,{material:'stone',pitch:170,force:.8,damp:1.2},r,m);strike(b,.055+r()*.02,{material:'stone',pitch:260,force:.45},r,m);for(let i=0;i<10;i++)strike(b,r()*.12,{material:'stone',pitch:1500+r()*2500,force:.03+.04*r()},r,m);return norm(lowpass(b,5000,m),.6);},
  'step-gravel':(r,m)=>{const b=buf(.38);for(let i=0;i<90;i++){const t=r()*r()*.28;strike(b,t,{material:'stone',pitch:900+r()*3200,force:(.1+.5*r()*r())*(1-t/.3)},r,m);}strike(b,.01,{material:'stone',pitch:110,force:.7},r,m);return norm(b,.6);},
  'door-creak':(r,m)=>{const b=buf(1.5);let t=.02;while(t<1.35){const u=t/1.4;const rate=38+70*m.sin(Math.PI*u)+r()*14;strike(b,t,{material:'wood',pitch:430+260*m.sin(Math.PI*u*1.4),force:.25+.5*m.sin(Math.PI*u),spread:.01},r,m);t+=1/rate;}return norm(b,.6);},
  'wind-loop':(r,m)=>{const s=6,n=Math.round(s*RATE),x=RATE;const raw=new Float32Array(n+x);let y1=0,y2=0,lp=0;for(let i=0;i<n+x;i++){const t=i/RATE;const f=380+220*m.sin(PI2*t/s)+110*m.sin(PI2*2*t/s+1);const k=PI2*f/RATE;const w=r()*2-1;y1+=k*(w-y1-y2*0);y1-=.012*y1;y2+=k*(y1-y2);lp+=.002*(w-lp);raw[i]=(y1-y2*.6+lp*2)*(.6+.4*m.sin(PI2*t/s+2));}
    const b=new Float32Array(n);for(let i=0;i<n;i++)b[i]=i<x?raw[i]*i/x+raw[n+i]*(1-i/x):raw[i];return norm(b,.5);},
};
// Music: patterns to samples.
const hz=(n,m)=>440*m.exp((n-69)*0.057762265046662105);
function pluck(out,at,note,g,r,m,bright=.5){const N=Math.max(2,Math.round(RATE/hz(note,m)));const d=new Float32Array(N);for(let i=0;i<N;i++)d[i]=r()*2-1;for(let p=0;p<2;p++)for(let i=1;i<N;i++)d[i]=d[i]*bright+d[i-1]*(1-bright);const s=Math.round(at*RATE),n=Math.round(2.2*RATE);for(let i=0,j=0;i<n;i++){const k=j+1===N?0:j+1;const v=d[j];d[j]=(d[j]+d[k])*.4985;out[(s+i)%out.length]+=v*g;j=k;}}
function pad(out,at,len,note,g,m){const s=Math.round(at*RATE),n=Math.min(out.length-s,Math.round(len*RATE));for(const det of[.996,1,1.004]){const st=hz(note,m)*det/RATE;let p=0,lp=0;for(let i=0;i<n;i++){const t=i/n;const e=t<.3?t/.3:t>.7?(1-t)/.3:1;lp+=.035*((2*p-1)-lp);out[s+i]+=lp*e*g;p+=st;if(p>=1)p-=1;}}}
function drum(out,at,g,m){const s=Math.round(at*RATE),n=Math.min(out.length-s,Math.round(.45*RATE));let p=0;for(let i=0;i<n;i++){const u=i/n;p+=(52+70*(1-u)**12)/RATE;out[s+i]+=m.sin(PI2*p)*(1-u)*(1-u)*g;}}
function room(b,mix){const lens=[1557,1617,1491,1422,1277,1356].map(n=>({d:new Float32Array(n*2+1),i:0,l:0}));const o=new Float32Array(b.length);
  for(let pass=0;pass<2;pass++)for(let i=0;i<b.length;i++){let s=0;for(const c of lens){const v=c.d[c.i];c.l+=.55*(v-c.l);c.d[c.i]=b[i]*.2+c.l*.86;c.i=c.i+1===c.d.length?0:c.i+1;s+=v;}if(pass===1)o[i]=b[i]+s*mix;}return o;}
const PENT=[0,2,3,7,10]; // on D, minor
export function song(r,m,intensity=1){const bpm=84,beat=60/bpm,bars=8,b=buf(bars*4*beat);const roots=[50,46,48,45,50,46,53,48];
  for(let bar=0;bar<bars;bar++){const T=bar*4*beat,root=roots[bar];for(const k of[0,7,12])pad(b,T,4*beat,root+k,.05,m);
    if(intensity>0){for(let e=0;e<8;e++)if(r()<.62)pluck(b,T+e*beat/2,62+12*(r()<.3?1:0)+PENT[Math.floor(r()*5)],.16*(e%2?.7:1),r,m);pluck(b,T,root-12,.35,r,m,.25);}
    if(intensity>1){for(const e of[0,1.5,2,3.5])drum(b,T+e*beat,.55,m);}}
  return norm(room(b,.35),.7);}
export const SONGS={calm:0,explore:1,fight:2};
export function hash(s){let h=0x811c9dc5;const u=new Uint32Array(s.buffer);for(const v of u){h^=v;h=Math.imul(h,0x01000193);}return(h>>>0).toString(16);}
export function hash16(s){let h=0x811c9dc5;for(const v of s){h^=Math.round(v*32767)&0xffff;h=Math.imul(h,0x01000193);}return(h>>>0).toString(16);}
export function runAll(m,now){const o={};for(const[k,f]of Object.entries({...SOUNDS,...Object.fromEntries(Object.entries(SONGS).map(([k,i])=>['song-'+k,(r,m)=>song(r,m,i)]))})){f(rng(7),m);const t=now();const s=f(rng(7),m);const ms=now()-t;let nan=0;for(const v of s)if(!(Math.abs(v)<=1))nan++;o[k]={seconds:+(s.length/RATE).toFixed(2),ms:+ms.toFixed(1),h:hash(s),h16:hash16(s),bad:nan};}return o;}
```
