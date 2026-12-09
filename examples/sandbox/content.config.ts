// What `npm run content:check`, `npm run art:sync` and the Vite plugin need for this game.
import { defineContentConfig, ENGINE_CONTENT } from 'display-engine/content/node';
import { scenePlugin } from 'display-engine/scene';
import { inputContent } from 'display-engine/input';
import { physicsContent } from 'display-engine/physics';
import { procgenContent } from 'display-engine/procgen/gen';
import { uiContent } from 'display-engine/ui';
import { game } from './src/sim/game.ts';

export default defineContentConfig({
  title: 'sandbox',
  layers: [ENGINE_CONTENT, 'content', 'art.gen'],
  plugins: [scenePlugin, physicsContent, procgenContent, inputContent, uiContent, game],
  art: { exportDir: 'public/assets' },
});
