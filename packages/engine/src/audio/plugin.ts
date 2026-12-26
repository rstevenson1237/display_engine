// audioPlugin (docs/design/E9-audio.md section 2.3, docs/design/E18-sound-playback.md): sound as a client plugin. It
// hears the sim's events after each tick and plays the cues content names, through four volume buses with meters, with
// captions through the ui. Voices follow their entities, looping sources play while they are in earshot, and effects
// echo in the listener's place. Generated tunes bring their layers in with the game's intensity (E19). A level's sounds are rendered before it starts. The plugin reads the world and never
// writes it. With no audio device it plays nothing, and nothing fails.

import { Matrix4, Quaternion, Vector3 } from 'three';
import {
  createData, Parent, Transform, worldTransform, type DataOf, type Entity, type EventType, type World,
} from '../core/index.ts';
import { type ClientPart, type ClientPlugin, type Engine } from '../render/index.ts';
import { type StyleSpec } from '../soundgen/index.ts';
import { GenCache } from '../procgen/cache.ts';
import { defaultWorker, type ProcgenPlugin } from '../procgen/plugin.ts';
import { WorkerPool, type WorkerLike } from '../procgen/pool.ts';
import { FlowKind, SettingKind, type UiPlugin } from '../ui/index.ts';
import { SoundBank, type BankStats } from './bank.ts';
import { echoAt, EchoUnits } from './echo.ts';
import { IntensityKind, SoundKind, styleIn, TuneKind, VariantPicker } from './generated.ts';
import { AUDIO_KINDS, AudioSettingsKind, BUSES, CueKind, EchoKind, MusicKind, type Bus } from './kinds.ts';
import { levelSounds } from './names.ts';
import { cueRequest, echoRequest, soundKey, soundRequests, tuneRequest, type SoundRequest } from './render.ts';
import { IntensityRequested, MusicRequested, SoundOn, SoundRequested, Sounds, audioSim } from './sim/index.ts';
import { cueLength, randomStream, rms } from './synth.ts';
import { layersAt, startTune, type TuneLayer, type TunePlayer } from './tune.ts';
import { chooseLoops, VoicePool, variation, type LoopCandidate } from './voices.ts';

export interface AudioOptions {
  /** The ui plugin, listed before this one: volume settings, captions and interface sounds go through it. */
  ui?: UiPlugin;
  /** Makes the audio context. Default: the browser's `AudioContext`; none, or one that throws, disables the plugin. */
  context?: () => AudioContext | undefined;
  /**
   * Whether the player may hear this entity's `sound-on` and `sounds`. Default: always. A strategy game passes its fog
   * check, so a side does not hear the other side's units being trained in the dark.
   */
  hears?: (world: World, entity: Entity) => boolean;
  /** Share the procgen plugin's workers for rendering sounds, instead of making one of its own. */
  procgen?: ProcgenPlugin;
  /** Makes the plugin's own worker. Default: the engine's worker. */
  worker?: () => WorkerLike;
}

export interface AudioStats extends BankStats {
  enabled: boolean;
  /** The context's state: `running`, `suspended`, `closed`, or `none` with no device. */
  state: string;
  /** One-shot sounds playing. */
  voices: number;
  /** Looping sources sounding: those in earshot, within the limits. */
  loops: number;
  /** Everything the audio device is playing: voices, loops and music, with those fading out. */
  sources: number;
  /** The echo the listener is in, or null. */
  echo: string | null;
  /** Echo units alive: the one sounding and those fading out. */
  echoes: number;
  /** Cues played since start. */
  played: number;
  /** The last 16 cues asked for, oldest first, whether or not they could play. */
  recent: string[];
  track: string | null;
  /** The intensity music plays at (E19), or null when the content has none. */
  intensity: string | null;
  /** The generated tune playing: seconds into its loop, and each layer's loudness now from 0 to 1. Null for other music. */
  tune: { at: number; layers: Record<string, number> } | null;
}

export interface AudioPlugin extends ClientPlugin {
  /** False with no audio device: nothing plays, meters read 0, captions still show. */
  readonly enabled: boolean;
  /**
   * Plays a cue. A spatial one plays at `at`, or at `entity` and follows it while it lives. Shows its caption. True if
   * a voice started.
   */
  play(cue: string, options?: { at?: Vector3; entity?: Entity }): boolean;
  /** Crossfades to a music track over `fade` seconds (default: the track's own), or fades out with null. */
  music(track: string | null, fade?: number): void;
  /**
   * Sets how tense the game is: the playing tune's layers fade in or out over `fade` seconds (default: the intensity's
   * own), and the tune plays on from where it is. It holds for later tracks and levels too.
   */
  intensity(id: string, fade?: number): void;
  /** The track playing, or null. */
  readonly track: string | null;
  volume(bus: Bus): number;
  setVolume(bus: Bus, value: number): void;
  /** A bus's meter: the RMS of its last 2048 samples after its volume. 0 with no device. */
  level(bus: Bus): number;
  /**
   * A bus's left and right meters, as `level`. The first call for a bus starts them, so it reads 0 until sound has
   * played for a moment.
   */
  sides(bus: Bus): [number, number];
  stats(): AudioStats;
}

type CueData = DataOf<typeof CueKind.schema>;

interface Graph {
  ctx: AudioContext;
  buses: Record<Bus, GainNode>;
  meters: Record<Bus, AnalyserNode>;
  sides: Partial<Record<Bus, [AnalyserNode, AnalyserNode]>>;
  /** Where effects cues enter: the effects bus and the echo both take from here. */
  effects: GainNode;
  echo: EchoUnits;
}

interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** Set for a spatial cue with a place. */
  panner?: PannerNode;
  /** The entity it follows, or 0. */
  entity: Entity;
}

/** A looping source in earshot. `playing` is undefined with no audio device. */
interface Loop {
  playing: Playing | undefined;
}

/** A request and its key. */
interface Keyed { request: SoundRequest; key: string }

/** Seconds a volume change takes. */
const VOLUME_RAMP = 0.02;
const RECENT = 16;
/** Seconds a looping source takes to come in or go out. */
const LOOP_FADE = 0.1;
/** Seconds between the starting points of one loop on neighbouring entities, so two of them do not play in step. */
const LOOP_STAGGER = 0.37;
/** Rendered sounds kept in the browser's cache, and in memory, in bytes. */
const CACHE_LIMIT = 100 * 1024 * 1024;
const CACHE_MEMORY = 16 * 1024 * 1024;

function defaultContext(): AudioContext | undefined {
  const C = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  return C === undefined ? undefined : new C();
}

export function audioPlugin(options: AudioOptions = {}): AudioPlugin {
  const ui = options.ui;
  let graph: Graph | undefined;
  let engine: Engine | undefined;
  let base = '/assets/';
  const volumes = Object.fromEntries(BUSES.map((b) => [b, 1])) as Record<Bus, number>;
  let bank: SoundBank<AudioBuffer> | undefined;
  const pool = new VoicePool<Playing>();
  const random = randomStream(0x5eed);
  const recent: string[] = [];
  const loops = new Map<string, Loop>();
  /** Looping sources whose caption has shown: each shows once, when it first comes into earshot. */
  const captioned = new Set<string>();
  let sources = 0;
  let played = 0;
  let track: { id: string; playing: Playing | undefined; tune: { player: TunePlayer; layers: TuneLayer[] } | undefined } | null = null;
  /** The intensity last asked for. Until then, the lowest one there is. */
  let asked: string | null = null;
  let warn: (key: string, message: string) => void = (_k, m) => console.warn(m);

  const cueOf = (id: string): CueData | undefined => {
    const content = engine?.content;
    if (content === undefined) return undefined;
    if (!content.has(CueKind, id)) { warn(`audio:cue:${id}`, `audio: no cue "${id}" in the content, so it is silent`); return undefined; }
    return content.get(CueKind, id);
  };

  const fallback = createData(AudioSettingsKind.schema);
  const settingsRecord = (): DataOf<typeof AudioSettingsKind.schema> => {
    const content = engine?.content;
    return content?.has(AudioSettingsKind, 'default') ? content.get(AudioSettingsKind, 'default') : fallback;
  };

  /**
   * Each record's requests and keys, made once: content hands out one frozen object for each record until it reloads. Empty
   * when the library refuses the record, which is then silent.
   */
  const requests = new WeakMap<object, Keyed[]>();
  const requestsOf = (what: string, record: object, make: () => SoundRequest[]): Keyed[] => {
    let r = requests.get(record);
    if (r === undefined) {
      try {
        r = make().map((request) => ({ request, key: soundKey(request) }));
      } catch (err) {
        r = [];
        warn(`audio:refused:${what}`, `audio: ${what} cannot be made, so it is silent: ${err instanceof Error ? err.message : String(err)}`);
      }
      requests.set(record, r);
    }
    return r;
  };
  const styleOf = (id: string): StyleSpec => styleIn(engine!.content.data.kinds, id);
  /** A cue's sounds: one, or one for each variant of the generated sound it names. */
  const cueSounds = (id: string, cue: CueData): Keyed[] => {
    const rate = settingsRecord().sampleRate;
    if (cue.sound === '') return requestsOf(`cue "${id}"`, cue, () => [cueRequest(id, cue, rate)]);
    const content = engine!.content;
    if (!content.has(SoundKind, cue.sound)) {
      warn(`audio:sound:${cue.sound}`, `audio: no sound "${cue.sound}" in the content, so cue "${id}" is silent`);
      return [];
    }
    const sound = content.get(SoundKind, cue.sound);
    return requestsOf(`sound "${cue.sound}"`, sound, () => soundRequests(cue.sound, sound, styleOf(sound['style'] as string), rate));
  };
  const tuneSounds = (id: string): Keyed[] => {
    const content = engine!.content;
    if (!content.has(TuneKind, id)) { warn(`audio:tune:${id}`, `audio: no tune "${id}" in the content, so it is silent`); return []; }
    const tune = content.get(TuneKind, id);
    return requestsOf(`tune "${id}"`, tune, () => [tuneRequest(id, tune, styleOf(tune['style'] as string), settingsRecord().sampleRate)]);
  };
  const echoSound = (g: Graph, id: string): Keyed => {
    const echo = engine!.content.get(EchoKind, id);
    return requestsOf(`echo "${id}"`, echo, () => [echoRequest(id, echo, g.ctx.sampleRate)])[0]!;
  };

  const variants = new VariantPicker(random);
  /** What a cue plays now. A generated sound plays another variant each time. */
  const bufferOf = (id: string, cue: CueData): AudioBuffer | undefined => {
    const sounds = cueSounds(id, cue);
    const pick = sounds[variants.next(cue.sound, sounds.length)];
    return pick === undefined ? undefined : bank?.get(pick.request, pick.key);
  };
  /** A cue's volume, for a gain. The samples of synth layers have it already. */
  const volumeOf = (cue: CueData): number => (cue.sound === '' ? 1 : cue.volume);

  /** An intensity's place in the order. One the content lacks is below them all. */
  const intensityLevel = (id: string): number =>
    (engine?.content.has(IntensityKind, id) ? engine.content.get(IntensityKind, id).level : -Infinity);
  const intensityNow = (): string | null => {
    const content = engine?.content;
    if (content === undefined) return null;
    if (asked !== null && content.has(IntensityKind, asked)) return asked;
    return content.ids(IntensityKind).reduce<string | null>((low, id) =>
      (low === null || intensityLevel(id) < intensityLevel(low) ? id : low), null);
  };

  const stopVoice = (p: Playing, fade = 0.01): void => {
    if (graph === undefined) return;
    const now = graph.ctx.currentTime;
    // From the value now: a voice may be stopped while it is still fading in.
    const from = p.gain.gain.value;
    p.gain.gain.cancelScheduledValues(now);
    p.gain.gain.setValueAtTime(from, now);
    p.gain.gain.setTargetAtTime(0, now, fade / 3);
    try { p.source.stop(now + fade); } catch { /* already stopped */ }
  };

  const matrix = new Matrix4();
  /** Where an entity is: its drawn position, or in the sim before it is drawn. Undefined when it has no place. */
  const placeOf = (entity: Entity, out: Vector3, drawn: boolean): Vector3 | undefined => {
    const e = engine;
    if (e === undefined || entity === 0 || !e.world.isAlive(entity)) return undefined;
    const root = drawn ? e.views.rootOf(entity) : undefined;
    if (root !== undefined) return root.getWorldPosition(out);
    if (!e.world.has(entity, Transform) && !e.world.has(entity, Parent)) return undefined;
    return out.setFromMatrixPosition(worldTransform(e.world, entity, matrix));
  };

  const move = (p: PannerNode, at: Vector3): void => {
    p.positionX.value = at.x;
    p.positionY.value = at.y;
    p.positionZ.value = at.z;
  };

  /** Starts a source into the cue's bus, through a panner when the cue is spatial and has a place. */
  const startSource = (g: Graph, cue: CueData, buffer: AudioBuffer, at: Vector3 | undefined, entity: Entity, loop: boolean,
    ended: (p: Playing) => void): Playing => {
    const { ctx } = g;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const v = variation(random, cue.vary.pitch, cue.vary.volume);
    v.gain *= volumeOf(cue);
    source.playbackRate.value = v.rate;
    const gain = ctx.createGain();
    source.connect(gain);
    const playing: Playing = { source, gain, entity };
    let out: AudioNode = gain;
    if (cue.spatial && at !== undefined) {
      const panner = ctx.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'linear';
      panner.refDistance = Math.max(0.01, cue.near);
      panner.maxDistance = Math.max(panner.refDistance + 0.01, cue.far);
      panner.rolloffFactor = 1;
      move(panner, at);
      gain.connect(panner);
      playing.panner = panner;
      out = panner;
    }
    out.connect(cue.bus === 'effects' ? g.effects : g.buses[cue.bus]);
    source.onended = () => {
      sources -= 1;
      source.disconnect();
      gain.disconnect();
      if (out !== gain) out.disconnect();
      ended(playing);
    };
    if (loop) {
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(v.gain, now + LOOP_FADE);
      source.start(now, (now + entity * LOOP_STAGGER) % buffer.duration);
    } else {
      gain.gain.value = v.gain;
      source.start();
    }
    sources += 1;
    return playing;
  };

  /** Shows a cue's caption while it plays, and never for less than the settings say. */
  const caption = (cue: CueData, buffer: AudioBuffer | undefined): void => {
    if (cue.caption === '' || ui === undefined) return;
    ui.caption(cue.caption, Math.max(buffer?.duration ?? cueLength(cue), settingsRecord().captionTime));
  };

  const play = (id: string, at?: Vector3, entity: Entity = 0): boolean => {
    recent.push(id);
    if (recent.length > RECENT) recent.shift();
    const cue = cueOf(id);
    if (cue === undefined) return false;
    const buffer = graph === undefined ? undefined : bufferOf(id, cue);
    caption(cue, buffer);
    if (graph === undefined || buffer === undefined) return false;
    // A sound with a point of its own stays there; one from an entity goes with it.
    const place = at ?? placeOf(entity, new Vector3(), false);
    const playing = startSource(graph, cue, buffer, place, at === undefined ? entity : 0, false, (p) => pool.end(p));
    for (const old of pool.start(id, playing, cue.voices, settingsRecord().voices)) stopVoice(old.handle);
    played += 1;
    return true;
  };

  const music = (id: string | null, fade?: number): void => {
    if (id === '') id = null;
    if ((track?.id ?? null) === id) return;
    const content = engine?.content;
    const record = id !== null && content?.has(MusicKind, id) ? content.get(MusicKind, id) : undefined;
    if (id !== null && record === undefined) warn(`audio:music:${id}`, `audio: no music "${id}" in the content`);
    const seconds = Math.max(0.01, fade !== undefined && fade >= 0 ? fade : record?.fade ?? 1.5);
    const old = track;
    if (old?.playing !== undefined) stopVoice(old.playing, seconds);
    track = id === null ? null : { id, playing: undefined, tune: undefined };
    if (graph === undefined || record === undefined || track === null) return;
    const mine = track;
    const g = graph;
    const start = (buffer: AudioBuffer, volume = 1): void => {
      if (track !== mine || graph !== g) return;
      const source = g.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = record.loop;
      const gain = g.ctx.createGain();
      const now = g.ctx.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(record.volume * volume, now + seconds);
      source.connect(gain).connect(g.buses.music);
      source.onended = () => { sources -= 1; source.disconnect(); gain.disconnect(); };
      source.start();
      sources += 1;
      mine.playing = { source, gain, entity: 0 };
    };
    if (record.tune !== '') {
      const sound = tuneSounds(record.tune)[0];
      const buffer = sound === undefined ? undefined : bank?.get(sound.request, sound.key);
      if (sound?.request.type !== 'tune' || buffer === undefined) return;
      const layers = sound.request.data.layers.map((l) => ({ id: l.id, from: l.from ?? '', pan: l.pan ?? 0 }));
      const player = startTune(g.ctx, buffer, layers, layersAt(layers, intensityNow(), intensityLevel), record.loop, g.buses.music);
      const now = g.ctx.currentTime;
      player.gain.gain.setValueAtTime(0, now);
      player.gain.gain.linearRampToValueAtTime(record.volume, now + seconds);
      player.source.onended = () => { sources -= 1; player.disconnect(); };
      sources += 1;
      mine.playing = { source: player.source, gain: player.gain, entity: 0 };
      mine.tune = { player, layers };
      return;
    }
    if (record.cue !== '') {
      const cue = cueOf(record.cue);
      const buffer = cue === undefined ? undefined : bufferOf(record.cue, cue);
      if (cue !== undefined && buffer !== undefined) start(buffer, volumeOf(cue));
      return;
    }
    if (record.file === '') { warn(`audio:music:${id}`, `audio: music "${id}" names no cue, tune or file`); return; }
    const url = `${base}${record.file}`;
    fetch(url)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then((bytes) => g.ctx.decodeAudioData(bytes))
      .then(start)
      .catch((err: unknown) => {
        warn(`audio:file:${url}`, `audio: music file ${url} is missing: ${err instanceof Error ? err.message : String(err)}`);
      });
  };

  const intensity = (id: string, fade?: number): void => {
    const content = engine?.content;
    if (content === undefined) return;
    if (!content.has(IntensityKind, id)) { warn(`audio:intensity:${id}`, `audio: no intensity "${id}" in the content`); return; }
    if (id === intensityNow()) { asked = id; return; }
    asked = id;
    const tune = track?.tune;
    if (tune === undefined) return;
    const seconds = fade !== undefined && fade >= 0 ? fade : content.get(IntensityKind, id).fade;
    tune.player.set(layersAt(tune.layers, id, intensityLevel), seconds);
  };

  const setVolume = (bus: Bus, value: number): void => {
    const v = Math.max(0, Number.isFinite(value) ? value : 0);
    volumes[bus] = v;
    if (graph === undefined) return;
    // A short straight ramp, which ends exactly on the value: quick, without a click, and silent at 0.
    const gain = graph.buses[bus].gain, now = graph.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(v, now + VOLUME_RAMP);
  };

  const meterData = new Float32Array(2048);
  let ownPool: WorkerPool | undefined;

  /** The sounds to have ready for a level: what its content names, the flow's interface sounds and `more` cues. */
  const wantedFor = (e: Engine, g: Graph, level: string, more: Iterable<string> = []): { sounds: SoundRequest[]; next: Set<string> } => {
    const names = levelSounds(e.content, e.sim.registry, level);
    const cues = new Set([...names.cues, ...more]);
    if (e.content.has(FlowKind, 'default')) {
      const flow = e.content.get(FlowKind, 'default');
      for (const id of [flow.soundMove, flow.soundAccept, flow.soundBack]) cues.add(id);
    }
    const sounds: SoundRequest[] = [];
    for (const id of cues) if (e.content.has(CueKind, id)) sounds.push(...cueSounds(id, e.content.get(CueKind, id)).map((s) => s.request));
    for (const id of names.tunes) sounds.push(...tuneSounds(id).map((s) => s.request));
    for (const id of names.echoes) if (e.content.has(EchoKind, id)) sounds.push(echoSound(g, id).request);
    return { sounds, next: new Set(names.next) };
  };

  /** The cues that live entities name: a generator or a system may have made some that the level's content does not. */
  const entityCues = (world: World): Set<string> => {
    const cues = new Set<string>();
    for (const x of world.query(SoundOn)) cues.add(world.get(x, SoundOn)!.cue);
    for (const x of world.query(Sounds)) {
      const own = world.get(x, Sounds)!;
      for (const on of own.on) cues.add(on.cue);
      for (const id of own.loop) cues.add(id);
    }
    return cues;
  };

  /**
   * Once a level is in the sim: keeps its sounds and those of the levels it can lead to, drops the rest, and renders in
   * the background what is missing.
   */
  let entered = '';
  let reloads = 0;
  const enter = (e: Engine): void => {
    entered = e.level;
    reloads = e.content.reloads;
    if (graph === undefined || bank === undefined) return;
    const here = wantedFor(e, graph, e.level, entityCues(e.world));
    const sounds = [...here.sounds];
    for (const id of here.next) sounds.push(...wantedFor(e, graph, id).sounds);
    const unique = [...new Set(sounds)];
    bank.keep(unique);
    void bank.prepare(unique);
  };

  const ear = new Vector3();
  const spot = new Vector3();

  /** Starts and stops looping sources: those in earshot sound, within the limits, and none while the game is paused. */
  const updateLoops = (e: Engine): void => {
    const world = e.world;
    const candidates: LoopCandidate[] = [];
    const found = new Map<string, { id: string; cue: CueData; entity: Entity; at: Vector3 | undefined }>();
    const alive = new Set<string>();
    for (const entity of world.query(Sounds)) {
      world.get(entity, Sounds)!.loop.forEach((id, i) => {
        const key = `${entity}|${i}|${id}`;
        alive.add(key);
        if (e.paused || (options.hears !== undefined && !options.hears(world, entity))) return;
        const cue = cueOf(id);
        if (cue === undefined) return;
        const at = cue.spatial ? placeOf(entity, spot, true)?.clone() : undefined;
        const distance = at === undefined ? 0 : at.distanceTo(ear);
        if (at !== undefined && distance > cue.far) return;
        found.set(key, { id, cue, entity, at });
        candidates.push({ key, cue: id, distance, playing: loops.has(key) });
      });
    }
    const chosen = chooseLoops(candidates, (id) => cueOf(id)?.voices ?? 1, settingsRecord().loops);
    for (const [key, loop] of loops) {
      if (chosen.has(key)) continue;
      if (loop.playing !== undefined) stopVoice(loop.playing, LOOP_FADE);
      loops.delete(key);
    }
    for (const key of captioned) if (!alive.has(key)) captioned.delete(key);
    for (const key of chosen) {
      if (loops.has(key)) continue;
      const { id, cue, entity, at } = found.get(key)!;
      const buffer = graph === undefined ? undefined : bufferOf(id, cue);
      if (!captioned.has(key)) { captioned.add(key); caption(cue, buffer); }
      const playing = graph === undefined || buffer === undefined ? undefined
        : startSource(graph, cue, buffer, at, entity, true, () => {});
      loops.set(key, { playing });
    }
  };

  /** Moves a voice to where its entity is drawn now. When the entity has gone, the voice stays where it was. */
  const follow = (p: Playing): void => {
    if (p.panner === undefined || p.entity === 0) return;
    const at = placeOf(p.entity, spot, true);
    if (at === undefined) p.entity = 0;
    else move(p.panner, at);
  };

  const updateEcho = (e: Engine, g: Graph): void => {
    g.echo.update();
    const named = echoAt(e.world, ear);
    const id = named !== null && e.content.has(EchoKind, named) ? named : null;
    if (id === g.echo.id) return;
    const record = id === null ? undefined : e.content.get(EchoKind, id);
    // Leaving for no echo takes as long as coming into the one that is left.
    const left = g.echo.id !== null && e.content.has(EchoKind, g.echo.id) ? e.content.get(EchoKind, g.echo.id).fade : 0;
    g.echo.set(id, record?.fade ?? left, record === undefined ? undefined : () => {
      const { request, key } = echoSound(g, id!);
      return { impulse: bank!.get(request, key), level: record.level };
    });
  };

  const client = (e: Engine): ClientPart => {
    engine = e;
    warn = (key, m) => e.assets.warnOnce(key, m);
    const doc = e.canvas.ownerDocument;
    try {
      const ctx = (options.context ?? defaultContext)();
      if (ctx !== undefined) {
        const make = (): { gain: GainNode; meter: AnalyserNode } => {
          const gain = ctx.createGain();
          const meter = ctx.createAnalyser();
          meter.fftSize = meterData.length;
          gain.connect(meter);
          return { gain, meter };
        };
        const master = make();
        master.gain.connect(ctx.destination);
        const buses = { master: master.gain } as Record<Bus, GainNode>;
        const meters = { master: master.meter } as Record<Bus, AnalyserNode>;
        for (const bus of BUSES) {
          if (bus === 'master') continue;
          const b = make();
          b.gain.connect(master.gain);
          buses[bus] = b.gain;
          meters[bus] = b.meter;
        }
        const effects = ctx.createGain();
        effects.connect(buses.effects);
        // Silence that always plays into every bus. A browser stops working on a bus that nothing plays into: a volume change
        // still on its ramp was then lost, and the next sound played at the old volume. The meters stopped with it.
        const silence = ctx.createConstantSource();
        silence.offset.value = 0;
        for (const bus of BUSES) silence.connect(buses[bus]);
        // Started once the context runs. Starting a source before the person's first key or click makes Chromium log a warning.
        const begin = (): void => {
          if (ctx.state !== 'running') return;
          ctx.removeEventListener('statechange', begin);
          silence.start();
        };
        ctx.addEventListener('statechange', begin);
        begin();
        graph = { ctx, buses, meters, sides: {}, effects, echo: new EchoUnits(ctx, effects, buses.effects) };
        for (const bus of BUSES) buses[bus].gain.value = volumes[bus];
        bank = new SoundBank<AudioBuffer>({
          make(channels, rate) {
            const buffer = ctx.createBuffer(channels.length, channels[0]!.length, rate);
            channels.forEach((samples, i) => buffer.copyToChannel(samples, i));
            return buffer;
          },
          pool() {
            const shared = options.procgen?.last?.pool;
            if (shared !== undefined) return shared;
            return (ownPool ??= new WorkerPool(options.worker ?? defaultWorker, 1));
          },
          cache: new GenCache({ name: 'display-engine-sound-1', limit: CACHE_LIMIT, memoryLimit: CACHE_MEMORY }),
          warn: (key, m) => warn(key, m),
        });
      }
    } catch (err) {
      graph = undefined;
      warn('audio:context', `audio: no sound, the audio device could not start: ${err instanceof Error ? err.message : String(err)}`);
    }

    // Browsers hold a context until the first gesture: resume it on the first key or pointer press.
    const wake = (): void => { if (graph?.ctx.state === 'suspended') void graph.ctx.resume(); };
    doc.addEventListener('pointerdown', wake, true);
    doc.addEventListener('keydown', wake, true);

    // Game events: the two the actions raise, and any event that names an entity with a `sound-on` or a `sounds` of it.
    const world = e.world;
    const stops: (() => void)[] = [];
    for (const type of e.sim.registry.events.values()) {
      if (type.name === SoundRequested.name) {
        stops.push(e.sim.on(SoundRequested, (ev) => { play(ev.cue, undefined, ev.entity); }));
        continue;
      }
      if (type.name === MusicRequested.name) {
        stops.push(e.sim.on(MusicRequested, (ev) => music(ev.track, ev.fade)));
        continue;
      }
      if (type.name === IntensityRequested.name) {
        stops.push(e.sim.on(IntensityRequested, (ev) => intensity(ev.intensity, ev.fade)));
        continue;
      }
      const fields = Object.entries(type.schema).filter(([, f]) => f.kind === 'entity').map(([k]) => k);
      if (fields.length === 0) continue;
      stops.push(e.sim.on(type as EventType, (ev) => {
        const data = ev as Record<string, unknown>;
        for (const f of fields) {
          const entity = data[f] as Entity;
          if (entity === 0 || !world.isAlive(entity)) continue;
          const single = world.get(entity, SoundOn);
          const sounds = world.get(entity, Sounds);
          if (single === undefined && sounds === undefined) continue;
          if (options.hears !== undefined && !options.hears(world, entity)) continue;
          if (single?.event === type.name) play(single.cue, undefined, entity);
          for (const on of sounds?.on ?? []) {
            if (on.event !== type.name || (on.field !== '' && on.field !== f)) continue;
            const point = on.at === '' ? undefined : data[on.at];
            play(on.cue, point instanceof Vector3 ? point.clone() : undefined, entity);
          }
        }
      }));
    }

    // Volume settings (E8 design note 2.1): every setting with the volume effect sets its bus, now and on change.
    if (ui !== undefined) {
      const content = e.content;
      const busOf = new Map<string, Bus>();
      for (const id of content.ids(SettingKind)) {
        const r = content.get(SettingKind, id);
        if (r.effect !== 'volume') continue;
        if (!(BUSES as readonly string[]).includes(r.bus)) {
          warn(`audio:bus:${id}`, `audio: setting "${id}" names bus "${r.bus}"; the buses are ${BUSES.join(', ')}`);
          continue;
        }
        busOf.set(id, r.bus as Bus);
      }
      try {
        const settings = ui.settings;
        for (const [id, bus] of busOf) setVolume(bus, Number(settings.get(id)));
        stops.push(settings.onChange((id, value) => {
          const bus = busOf.get(id);
          if (bus !== undefined) setVolume(bus, Number(value));
        }));
        stops.push(ui.onSound((cue) => { play(cue); }));
      } catch {
        warn('audio:ui', 'audio: list the audio plugin after the ui plugin, so it can read volume settings');
      }
    }

    const forward = new Vector3();
    const up = new Vector3();
    const q = new Quaternion();
    return {
      async prepareLevel(id, progress) {
        if (graph !== undefined) await bank?.prepare(wantedFor(e, graph, id).sounds, progress);
      },
      levelLoaded() { enter(e); },
      restored() {
        // Entity ids may now name other entities: voices stay where they are, and loops start again from the world.
        for (const v of pool.voices) v.handle.entity = 0;
        for (const loop of loops.values()) if (loop.playing !== undefined) stopVoice(loop.playing, LOOP_FADE);
        loops.clear();
        enter(e);
      },
      frameEnd() {
        // A rule changed the level inside a tick, or the content was reloaded.
        if (e.level !== entered || e.content.reloads !== reloads) enter(e);
        e.view.getWorldPosition(ear);
        updateLoops(e);
        if (graph === undefined) return;
        for (const v of pool.voices) follow(v.handle);
        for (const loop of loops.values()) if (loop.playing !== undefined) follow(loop.playing);
        updateEcho(e, graph);
        const l = graph.ctx.listener;
        const view = e.view;
        view.getWorldQuaternion(q);
        forward.set(0, 0, -1).applyQuaternion(q);
        up.set(0, 1, 0).applyQuaternion(q);
        const p = ear;
        if (l.positionX !== undefined) {
          l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
          l.forwardX.value = forward.x; l.forwardY.value = forward.y; l.forwardZ.value = forward.z;
          l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z;
        } else {
          l.setPosition(p.x, p.y, p.z);
          l.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
        }
      },
      dispose() {
        for (const stop of stops) stop();
        doc.removeEventListener('pointerdown', wake, true);
        doc.removeEventListener('keydown', wake, true);
        for (const v of pool.voices) stopVoice(v.handle);
        for (const loop of loops.values()) if (loop.playing !== undefined) stopVoice(loop.playing);
        pool.clear();
        loops.clear();
        captioned.clear();
        graph?.echo.dispose();
        bank?.dispose();
        bank = undefined;
        ownPool?.dispose();
        ownPool = undefined;
        track = null;
        if (graph !== undefined) void graph.ctx.close();
        graph = undefined;
        engine = undefined;
      },
    };
  };

  return {
    name: 'audio',
    kinds: AUDIO_KINDS,
    ...audioSim,
    client,
    assets(env) {
      base = env.base;
      return {};
    },
    get enabled() { return graph !== undefined; },
    get track() { return track?.id ?? null; },
    play(cue, opts = {}) { return play(cue, opts.at, opts.entity); },
    music,
    intensity,
    volume(bus) { return volumes[bus]; },
    setVolume,
    level(bus) {
      if (graph === undefined) return 0;
      graph.meters[bus].getFloatTimeDomainData(meterData);
      return rms(meterData);
    },
    sides(bus) {
      if (graph === undefined) return [0, 0];
      const { ctx } = graph;
      let sides = graph.sides[bus];
      if (sides === undefined) {
        // Two channels whatever plays: a splitter alone would leave the right side empty for a sound with one.
        const both = ctx.createGain();
        both.channelCount = 2;
        both.channelCountMode = 'explicit';
        const splitter = ctx.createChannelSplitter(2);
        const make = (channel: number): AnalyserNode => {
          const meter = ctx.createAnalyser();
          meter.fftSize = meterData.length;
          splitter.connect(meter, channel);
          return meter;
        };
        graph.buses[bus].connect(both).connect(splitter);
        sides = [make(0), make(1)];
        graph.sides[bus] = sides;
      }
      const read = (meter: AnalyserNode): number => {
        meter.getFloatTimeDomainData(meterData);
        return rms(meterData);
      };
      return [read(sides[0]), read(sides[1])];
    },
    stats() {
      let sounding = 0;
      for (const loop of loops.values()) if (loop.playing !== undefined) sounding += 1;
      return {
        enabled: graph !== undefined,
        state: graph?.ctx.state ?? 'none',
        voices: pool.count,
        loops: sounding,
        sources,
        echo: graph?.echo.id ?? null,
        echoes: graph?.echo.count ?? 0,
        ...(bank?.stats() ?? { buffers: 0, rendered: 0, cached: 0, failed: 0, late: [] }),
        played,
        recent: [...recent],
        track: track?.id ?? null,
        intensity: intensityNow(),
        tune: track?.tune === undefined ? null : { at: track.tune.player.at(), layers: track.tune.player.levels() },
      };
    },
  };
}
