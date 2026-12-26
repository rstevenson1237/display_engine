// What `npm run content:check`, `npm run art:sync` and the Vite plugin need for the arena.
import { AUDIO_CONTENT, defineContentConfig, ENGINE_CONTENT, KIT_COMMON_CONTENT, KIT_TPS_CONTENT } from 'display-engine/content/node';
import { audioContent } from 'display-engine/audio';
import { scenePlugin } from 'display-engine/scene';
import { inputContent } from 'display-engine/input';
import { physicsContent } from 'display-engine/physics';
import { uiContent } from 'display-engine/ui';
import { navContent } from 'display-engine/nav';
import { aiContent } from 'display-engine/ai';
import { kitCommonContent } from 'display-engine/kit-common/sim';
import { effectsContent } from 'display-engine/effects/sim';
import { banners } from './src/sim/banner.ts';
import { thirdPerson } from './src/third-person.ts';
import { makers } from './src/makers/index.ts';

export default defineContentConfig({
  title: 'arena',
  layers: [ENGINE_CONTENT, AUDIO_CONTENT, KIT_COMMON_CONTENT, KIT_TPS_CONTENT, 'content', 'art.gen'],
  plugins: [scenePlugin, physicsContent, inputContent, uiContent, audioContent, navContent, aiContent, kitCommonContent, effectsContent,
    thirdPerson.content, banners],
  makers,
  // The published site has the arena's review page at arena/review/.
  review: true,
  art: { exportDir: 'public/assets' },
});
