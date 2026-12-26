// What `npm run content:check`, `npm run art:sync` and the Vite plugin need for this game.
import { AUDIO_CONTENT, defineContentConfig, ENGINE_CONTENT } from 'display-engine/content/node';
import { audioContent } from 'display-engine/audio';
import { scenePlugin } from 'display-engine/scene';
import { inputContent } from 'display-engine/input';
import { physicsContent } from 'display-engine/physics';
import { procgenContent } from 'display-engine/procgen/gen';
import { uiContent } from 'display-engine/ui';
import { navContent } from 'display-engine/nav';
import { aiContent } from 'display-engine/ai';
import { game } from './src/sim/game.ts';
import { guards } from './src/sim/guard.ts';
import { makers } from './src/makers/index.ts';

export default defineContentConfig({
  title: 'sandbox',
  layers: [ENGINE_CONTENT, AUDIO_CONTENT, 'content', 'art.gen'],
  plugins: [scenePlugin, physicsContent, procgenContent, inputContent, uiContent, audioContent, navContent, aiContent, game, guards],
  art: { exportDir: 'public/assets' },
  makers,
  // The review page shows the sandbox's models, sprites and painted icons, at sandbox/review/ on the published site.
  pictures: './src/pictures.ts',
  review: true,
});
