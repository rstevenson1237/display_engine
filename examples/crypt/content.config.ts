// What `npm run content:check` and the Vite plugin need for the crypt.
import { AUDIO_CONTENT, defineContentConfig, ENGINE_CONTENT } from 'display-engine/content/node';
import { audioContent } from 'display-engine/audio';
import { scenePlugin } from 'display-engine/scene';
import { inputContent } from 'display-engine/input';
import { physicsContent } from 'display-engine/physics';
import { uiContent } from 'display-engine/ui';
import { navContent } from 'display-engine/nav';
import { aiContent } from 'display-engine/ai';
import { kitCommonContent } from 'display-engine/kit-common/sim';
import { effectsContent } from 'display-engine/effects/sim';
import { firstPerson } from './src/first-person.ts';
import { crypt } from './src/sim/game.ts';

export default defineContentConfig({
  title: 'crypt',
  layers: [ENGINE_CONTENT, AUDIO_CONTENT, 'content'],
  plugins: [scenePlugin, physicsContent, inputContent, uiContent, audioContent, navContent, aiContent, kitCommonContent, effectsContent,
    ...firstPerson.content, crypt],
});
