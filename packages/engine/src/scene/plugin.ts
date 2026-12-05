// The scene module's plugin: every component, kind and block that drawing reads. Games list it, in the sim and in
// their content config, before any plugin that draws.

import { type Plugin } from '../core/index.ts';
import { SCENE_COMPONENTS } from './components.ts';
import { Environment, SCENE_KINDS } from './kinds.ts';
import { CAMERA_KINDS } from './cameras.ts';

export const scenePlugin: Plugin = {
  name: 'scene',
  components: SCENE_COMPONENTS,
  kinds: [...SCENE_KINDS, ...CAMERA_KINDS],
  levelBlocks: [Environment],
};
