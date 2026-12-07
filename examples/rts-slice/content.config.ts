// What `npm run content:check` and the Vite plugin need for this game. The strategy slice uses no physics.
import { defineContentConfig, ENGINE_CONTENT } from 'display-engine/content/node';
import { scenePlugin } from 'display-engine/scene';
import { inputContent } from 'display-engine/input';
import { game } from './src/sim/game.ts';

export default defineContentConfig({
  title: 'rts-slice',
  layers: [ENGINE_CONTENT, 'content'],
  plugins: [scenePlugin, inputContent, game],
});
