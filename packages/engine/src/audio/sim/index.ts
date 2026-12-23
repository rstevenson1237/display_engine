// The simulation half of audio (docs/design/E9-audio.md section 2.2): what game state and level rules use to ask for
// sound (E18: and where it echoes). The sim never plays anything. It raises events, and the audio plugin hears them after the tick.

import { defineComponent, defineEvent, t, type Plugin } from '../../core/index.ts';
import { defineAction } from '../../content/index.ts';

/** Plays `cue` when an event named `event` names this entity in any of its entity fields. */
export const SoundOn = defineComponent('SoundOn', {
  event: t.str(),
  cue: t.ref('cue'),
}, { args: ['event'] });

/**
 * An entity's sounds (E18 design note 2). Each `on` plays its cue when an event named `event` names this entity, in its
 * entity field `field` (any entity field when empty), at the entity or at the event's point field `at` when set. Each
 * `loop` cue plays over and over while the entity lives, wherever it goes. A place with a sound is an entity with this
 * and no drawing.
 */
export const Sounds = defineComponent('Sounds', {
  on: t.list(t.struct({ event: t.str(), cue: t.ref('cue'), field: t.str(''), at: t.str('') },
    { args: ['event', 'cue'] }), { each: 'on' }),
  loop: t.list(t.ref('cue'), { each: 'loop' }),
});

/**
 * A place with an echo: while the listener is inside, effects sound with the `echo` record. The box stands on the
 * entity's origin and turns with it, as a shape does; a size of 0 0 0 is everywhere. The smallest zone around the
 * listener wins.
 */
export const EchoZone = defineComponent('EchoZone', { echo: t.ref('echo'), size: t.vec3() }, { args: ['echo'] });

/** A rule or a system asks for a cue, placed at `entity` when it is spatial and the entity is alive. */
export const SoundRequested = defineEvent('sound-requested', { cue: t.ref('cue'), entity: t.entity() });

/** A rule or a system asks for a music track; an empty track fades the music out. `fade` below 0: the track's own. */
export const MusicRequested = defineEvent('music-requested', { track: t.str(), fade: t.num(-1) });

export const PlaySound = defineAction('play-sound', { cue: t.ref('cue'), entity: t.entity() }, (world, data, context) => {
  const name = data['entity'] as string;
  world.emit(SoundRequested, { cue: data['cue'] as string, entity: name === '' ? 0 : context.entity(name) });
}, { args: ['cue'] });

export const PlayMusic = defineAction('play-music', { track: t.ref('music'), fade: t.num(-1) }, (world, data) => {
  world.emit(MusicRequested, { track: data['track'] as string, fade: data['fade'] as number });
}, { args: ['track'] });

/** Fades the music out over `fade` seconds (below 0: the playing track's own). */
export const StopMusic = defineAction('stop-music', { fade: t.num(-1) }, (world, data) => {
  world.emit(MusicRequested, { track: '', fade: data['fade'] as number });
});

/** A rule or a system says how tense the game is now (E19): music brings its layers in or out. `fade` below 0: the intensity's own. */
export const IntensityRequested = defineEvent('intensity-requested', { intensity: t.ref('intensity'), fade: t.num(-1) });

export const MusicIntensity = defineAction('music-intensity', { intensity: t.ref('intensity'), fade: t.num(-1) }, (world, data) => {
  world.emit(IntensityRequested, { intensity: data['intensity'] as string, fade: data['fade'] as number });
}, { args: ['intensity'] });

/** The simulation parts alone: the components, the actions and the events. */
export const audioSim = {
  components: [SoundOn, Sounds, EchoZone],
  events: [SoundRequested, MusicRequested, IntensityRequested],
  actions: [PlaySound, PlayMusic, StopMusic, MusicIntensity],
} satisfies Omit<Plugin, 'name'>;
