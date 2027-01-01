// What `npm run content:check`, `npm run art:sync` and the Vite plugin need for the depths.
import {
  AUDIO_CONTENT, defineContentConfig, ENGINE_CONTENT, KIT_COMMON_CONTENT, KIT_FPS_CONTENT,
} from 'display-engine/content/node';
import { audioContent } from 'display-engine/audio';
import { scenePlugin } from 'display-engine/scene';
import { inputContent } from 'display-engine/input';
import { physicsContent } from 'display-engine/physics';
import { procgenContent } from 'display-engine/procgen/gen';
import { uiContent } from 'display-engine/ui';
import { navContent } from 'display-engine/nav';
import { aiContent } from 'display-engine/ai';
import { kitCommonContent } from 'display-engine/kit-common/sim';
import { effectsContent } from 'display-engine/effects/sim';
import { firstPerson } from './src/first-person.ts';
import { depths } from './src/sim/game.ts';

export default defineContentConfig({
  title: 'depths',
  layers: [ENGINE_CONTENT, AUDIO_CONTENT, KIT_COMMON_CONTENT, KIT_FPS_CONTENT, 'content', 'art.gen'],
  plugins: [scenePlugin, physicsContent, procgenContent, inputContent, uiContent, audioContent, navContent, aiContent,
    kitCommonContent, effectsContent, ...firstPerson.content, depths],
  art: { exportDir: 'public/assets' },
});
