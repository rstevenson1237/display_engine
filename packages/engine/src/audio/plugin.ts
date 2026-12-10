// audioPlugin (docs/design/E9-audio.md section 2.3): sound as a client plugin. It hears the sim's events after each
// tick and plays the cues content names, through four volume buses with meters, with captions through the ui. It reads
// the world and never writes it. With no audio device it plays nothing, and nothing fails.

import { Quaternion, Vector3 } from 'three';
import { createData, Transform, type DataOf, type Entity, type EventType, type World } from '../core/index.ts';
import { type ClientPart, type ClientPlugin, type Engine } from '../render/index.ts';
import { SettingKind, type UiPlugin } from '../ui/index.ts';
import { AUDIO_KINDS, AudioSettingsKind, BUSES, CueKind, MusicKind, type Bus } from './kinds.ts';
import { MusicRequested, SoundOn, SoundRequested, audioSim } from './sim/index.ts';
import { cueLength, randomStream, renderCue, rms, type CueRecord } from './synth.ts';
import { VoicePool, variation } from './voices.ts';

export interface AudioOptions {
  /** The ui plugin, listed before this one: volume settings, captions and interface sounds go through it. */
  ui?: UiPlugin;
  /** Makes the audio context. Default: the browser's `AudioContext`; none, or one that throws, disables the plugin. */
  context?: () => AudioContext | undefined;
  /**
   * Whether the player may hear a `sound-on` sound from this entity. Default: always. A strategy game passes its fog
   * check, so a side does not hear the other side's units being trained in the dark.
   */
  hears?: (world: World, entity: Entity) => boolean;
}

export interface AudioStats {
  enabled: boolean;
  /** The context's state: `running`, `suspended`, `closed`, or `none` with no device. */
  state: string;
  voices: number;
  /** Cues rendered to buffers so far. */
  buffers: number;
  /** Cues played since start. */
  played: number;
  /** The last 16 cues asked for, oldest first, whether or not they could play. */
  recent: string[];
  track: string | null;
}

export interface AudioPlugin extends ClientPlugin {
  /** False with no audio device: nothing plays, meters read 0, captions still show. */
  readonly enabled: boolean;
  /** Plays a cue, placed at `at` when it is spatial. Shows its caption. True if a voice started. */
  play(cue: string, options?: { at?: Vector3 }): boolean;
  /** Crossfades to a music track over `fade` seconds (default: the track's own), or fades out with null. */
  music(track: string | null, fade?: number): void;
  /** The track playing, or null. */
  readonly track: string | null;
  volume(bus: Bus): number;
  setVolume(bus: Bus, value: number): void;
  /** A bus's meter: the RMS of its last 2048 samples after its volume. 0 with no device. */
  level(bus: Bus): number;
  stats(): AudioStats;
}

type CueData = DataOf<typeof CueKind.schema>;

interface Graph {
  ctx: AudioContext;
  buses: Record<Bus, GainNode>;
  meters: Record<Bus, AnalyserNode>;
}

interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/** Seconds a volume change takes. */
const VOLUME_RAMP = 0.02;
const RECENT = 16;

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
  const buffers = new Map<string, AudioBuffer>();
  const pool = new VoicePool<Playing>();
  const random = randomStream(0x5eed);
  const recent: string[] = [];
  let played = 0;
  let track: { id: string; playing: Playing | undefined; gain: GainNode | undefined } | null = null;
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

  const bufferOf = (id: string, cue: CueRecord): AudioBuffer | undefined => {
    if (graph === undefined) return undefined;
    let buffer = buffers.get(id);
    if (buffer !== undefined) return buffer;
    const rate = settingsRecord().sampleRate;
    const samples = renderCue(id, cue, rate);
    buffer = graph.ctx.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    buffers.set(id, buffer);
    return buffer;
  };

  const stopVoice = (p: Playing, fade = 0.01): void => {
    if (graph === undefined) return;
    const now = graph.ctx.currentTime;
    p.gain.gain.setTargetAtTime(0, now, fade / 3);
    try { p.source.stop(now + fade); } catch { /* already stopped */ }
  };

  const play = (id: string, at?: Vector3): boolean => {
    recent.push(id);
    if (recent.length > RECENT) recent.shift();
    const cue = cueOf(id);
    if (cue === undefined) return false;
    const seconds = cueLength(cue);
    if (cue.caption !== '' && ui !== undefined) ui.caption(cue.caption, Math.max(seconds, settingsRecord().captionTime));
    if (graph === undefined) return false;
    const buffer = bufferOf(id, cue);
    if (buffer === undefined) return false;
    const { ctx } = graph;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const v = variation(random, cue.vary.pitch, cue.vary.volume);
    source.playbackRate.value = v.rate;
    const gain = ctx.createGain();
    gain.gain.value = v.gain;
    source.connect(gain);
    let out: AudioNode = gain;
    if (cue.spatial && at !== undefined) {
      const panner = ctx.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'linear';
      panner.refDistance = Math.max(0.01, cue.near);
      panner.maxDistance = Math.max(panner.refDistance + 0.01, cue.far);
      panner.rolloffFactor = 1;
      panner.positionX.value = at.x;
      panner.positionY.value = at.y;
      panner.positionZ.value = at.z;
      gain.connect(panner);
      out = panner;
    }
    out.connect(graph.buses[cue.bus]);
    const playing: Playing = { source, gain };
    for (const old of pool.start(id, playing, cue.voices, settingsRecord().voices)) stopVoice(old.handle);
    source.onended = () => {
      pool.end(playing);
      source.disconnect();
      gain.disconnect();
      if (out !== gain) out.disconnect();
    };
    source.start();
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
    track = id === null ? null : { id, playing: undefined, gain: undefined };
    if (graph === undefined || record === undefined || track === null) return;
    const mine = track;
    const g = graph;
    const start = (buffer: AudioBuffer): void => {
      if (track !== mine || graph !== g) return;
      const source = g.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = record.loop;
      const gain = g.ctx.createGain();
      const now = g.ctx.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(record.volume, now + seconds);
      source.connect(gain).connect(g.buses.music);
      source.onended = () => { source.disconnect(); gain.disconnect(); };
      source.start();
      mine.playing = { source, gain };
      mine.gain = gain;
    };
    if (record.cue !== '') {
      const cue = cueOf(record.cue);
      const buffer = cue === undefined ? undefined : bufferOf(record.cue, cue);
      if (buffer !== undefined) start(buffer);
      return;
    }
    if (record.file === '') { warn(`audio:music:${id}`, `audio: music "${id}" names neither a cue nor a file`); return; }
    const url = `${base}${record.file}`;
    fetch(url)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then((bytes) => g.ctx.decodeAudioData(bytes))
      .then(start)
      .catch((err: unknown) => {
        warn(`audio:file:${url}`, `audio: music file ${url} is missing: ${err instanceof Error ? err.message : String(err)}`);
      });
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
        graph = { ctx, buses, meters };
        for (const bus of BUSES) buses[bus].gain.value = volumes[bus];
      }
    } catch (err) {
      graph = undefined;
      warn('audio:context', `audio: no sound, the audio device could not start: ${err instanceof Error ? err.message : String(err)}`);
    }

    // Browsers hold a context until the first gesture: resume it on the first key or pointer press.
    const wake = (): void => { if (graph?.ctx.state === 'suspended') void graph.ctx.resume(); };
    doc.addEventListener('pointerdown', wake, true);
    doc.addEventListener('keydown', wake, true);

    // Game events: the two the actions raise, and any event that names an entity with a `sound-on` of its name.
    const world = e.world;
    const stops: (() => void)[] = [];
    const placeOf = (entity: Entity): Vector3 | undefined =>
      entity !== 0 && world.isAlive(entity) ? world.get(entity, Transform)?.position.clone() : undefined;
    for (const type of e.sim.registry.events.values()) {
      if (type.name === SoundRequested.name) {
        stops.push(e.sim.on(SoundRequested, (ev) => { play(ev.cue, placeOf(ev.entity)); }));
        continue;
      }
      if (type.name === MusicRequested.name) {
        stops.push(e.sim.on(MusicRequested, (ev) => music(ev.track, ev.fade)));
        continue;
      }
      const fields = Object.entries(type.schema).filter(([, f]) => f.kind === 'entity').map(([k]) => k);
      if (fields.length === 0) continue;
      stops.push(e.sim.on(type as EventType, (ev) => {
        const data = ev as Record<string, unknown>;
        for (const f of fields) {
          const entity = data[f] as Entity;
          if (entity === 0 || !world.isAlive(entity)) continue;
          const on = world.get(entity, SoundOn);
          if (on === undefined || on.event !== type.name) continue;
          if (options.hears !== undefined && !options.hears(world, entity)) continue;
          play(on.cue, placeOf(entity));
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
      frameEnd() {
        if (graph === undefined) return;
        const l = graph.ctx.listener;
        const view = e.view;
        view.getWorldQuaternion(q);
        forward.set(0, 0, -1).applyQuaternion(q);
        up.set(0, 1, 0).applyQuaternion(q);
        const p = view.getWorldPosition(new Vector3());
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
        pool.clear();
        buffers.clear();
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
    play(cue, opts = {}) { return play(cue, opts.at); },
    music,
    volume(bus) { return volumes[bus]; },
    setVolume,
    level(bus) {
      if (graph === undefined) return 0;
      graph.meters[bus].getFloatTimeDomainData(meterData);
      return rms(meterData);
    },
    stats() {
      return {
        enabled: graph !== undefined,
        state: graph?.ctx.state ?? 'none',
        voices: pool.count,
        buffers: buffers.size,
        played,
        recent: [...recent],
        track: track?.id ?? null,
      };
    },
  };
}
