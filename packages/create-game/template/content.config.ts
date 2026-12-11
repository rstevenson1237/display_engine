// What `npm run content:check`, `npm run art:sync` and the Vite plugin need: the content folders in layer order and
// every plugin whose components, kinds and actions the content may name.
import { defineContentConfig, ENGINE_CONTENT } from 'display-engine/content/node';
import { scenePlugin } from 'display-engine/scene';
import { inputContent } from 'display-engine/input';
import { physicsContent } from 'display-engine/physics';
import { uiContent } from 'display-engine/ui';
import { game } from './src/sim/game.ts';

export default defineContentConfig({
  title: '{{title}}',
  layers: [ENGINE_CONTENT, 'content', 'art.gen'],
  plugins: [scenePlugin, physicsContent, inputContent, uiContent, game],
  art: { exportDir: 'public/assets' },
});
