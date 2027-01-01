// The crypt's own rules (docs/design/E11-first-person-kit.md section 5). Almost everything comes from the kits and the
// level's rules in content/levels/crypt.kdl; the game adds only its goal, `escaped`, which a level rule raises when the
// player reaches the exit.

import { defineEvent, type Plugin } from 'display-engine/core';

/** The player reached the exit. */
export const Escaped = defineEvent('escaped', {});

export const crypt: Plugin = {
  name: 'crypt',
  requires: ['fps-player'],
  events: [Escaped],
};
