// What `npm run content:check`, `npm run art:sync` and the Vite plugin need for the benchmark.
import { defineContentConfig, ENGINE_CONTENT } from 'display-engine/content/node';
import { scenePlugin } from 'display-engine/scene';
import { effectsContent } from 'display-engine/effects/sim';
import { bench } from './src/sim/bench.ts';

export default defineContentConfig({
  title: 'bench',
  layers: [ENGINE_CONTENT, 'content', 'art.gen'],
  plugins: [scenePlugin, effectsContent, bench],
  art: { exportDir: 'public/assets' },
});
