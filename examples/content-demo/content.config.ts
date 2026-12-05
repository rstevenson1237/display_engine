// What `npm run content:check` and the Vite plugin need to compile this game's content.
import { defineContentConfig } from 'display-engine/content/node';
import { game } from './src/sim/game.ts';

export default defineContentConfig({
  title: 'content-demo',
  layers: ['content'],
  plugins: [game],
});
