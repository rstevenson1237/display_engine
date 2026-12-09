// Weapon sounds (docs/design/E11-first-person-kit.md section 3.3): each shot plays its weapon's `sound` cue at the
// shooter. It hears events after the tick and never writes the world.

import { Transform } from '../core/index.ts';
import { type ClientPlugin, type Engine } from '../render/index.ts';
import { type AudioPlugin } from '../audio/index.ts';
import { Shot, WeaponKind } from './sim/index.ts';

export function weaponSounds(audio: AudioPlugin): ClientPlugin {
  return {
    name: 'weapon-sounds',
    requires: ['kit-common'],
    client(engine: Engine) {
      const stop = engine.sim.on(Shot, (e) => {
        if (!engine.content.has(WeaponKind, e.weapon)) return;
        const cue = engine.content.get(WeaponKind, e.weapon).sound;
        if (cue === '') return;
        const at = engine.world.get(e.shooter, Transform)?.position;
        audio.play(cue, at === undefined ? {} : { at: at.clone() });
      });
      return { dispose: stop };
    },
  };
}
