// What `npm run content:check` and the Vite plugin need for this game.
import { defineContentConfig, ENGINE_CONTENT } from 'display-engine/content/node';
import { scenePlugin } from 'display-engine/scene';
import { inputContent } from 'display-engine/input';
import { physicsContent } from 'display-engine/physics';
import { game } from './src/sim/game.ts';

export default defineContentConfig({
  title: 'tps-slice',
  layers: [ENGINE_CONTENT, 'content'],
  plugins: [scenePlugin, physicsContent, inputContent, game],
});
