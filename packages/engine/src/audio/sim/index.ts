// The simulation half of audio (docs/design/E9-audio.md section 2.2): what game state and level rules use to ask for
// sound. The sim never plays anything. It raises events, and the audio plugin hears them after the tick.

import { defineComponent, defineEvent, t, type Plugin } from '../../core/index.ts';
import { defineAction } from '../../content/index.ts';

/** Plays `cue` when an event named `event` names this entity in any of its entity fields. */
export const SoundOn = defineComponent('SoundOn', {
  event: t.str(),
  cue: t.ref('cue'),
}, { args: ['event'] });

/** A rule or a system asks for a cue, placed at `entity` when it is spatial and the entity is alive. */
export const SoundRequested = defineEvent('sound-requested', { cue: t.str(), entity: t.entity() });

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

/** The simulation parts alone: the component, the actions and the events. */
export const audioSim = {
  components: [SoundOn],
  events: [SoundRequested, MusicRequested],
  actions: [PlaySound, PlayMusic, StopMusic],
} satisfies Omit<Plugin, 'name'>;
