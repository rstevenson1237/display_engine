// The demo's rules: health that regenerates, and a wound counter. Every number lives in content/.

import { defineComponent, defineEvent, defineSystem, t, type Plugin } from 'display-engine/core';
import { defineAction } from 'display-engine/content';

export const Health = defineComponent('Health', { hp: t.num(100).state(), max: t.num(100) });
export const Regen = defineComponent('Regen', { rate: t.num(1) });
export const Banner = defineComponent('Banner', { text: t.ref('text') }, { args: ['text'] });

/** Raised by the `announce` action: the page shows the text. */
export const Announced = defineEvent('announced', { text: t.str() });

const regen = defineSystem({
  name: 'regen',
  stage: 'step',
  run(world, dt) {
    for (const e of world.query(Health, Regen)) {
      const h = world.get(e, Health)!;
      h.hp = Math.min(h.max, h.hp + world.get(e, Regen)!.rate * dt);
    }
  },
});

const announce = defineAction('announce', { text: t.ref('text') }, (world, data) => {
  world.emit(Announced, { text: data['text'] as string });
}, { args: ['text'] });

export const game: Plugin = {
  name: 'content-demo',
  components: [Health, Regen, Banner],
  events: [Announced],
  actions: [announce],
  systems: [regen],
};
