// The depths' own rules (docs/design/E12-levels-from-maps.md section 7). The levels are built from maps and a glTF
// scene, and their rules are KDL; the game adds only its goal, `escaped`, which the last level's rule raises.

import { defineEvent, type Plugin } from 'display-engine/core';

/** The player left the hall, the last level. */
export const Escaped = defineEvent('escaped', {});

export const depths: Plugin = {
  name: 'depths',
  requires: ['fps-player'],
  events: [Escaped],
};
