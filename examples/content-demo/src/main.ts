// The content demo: a sim made from compiled KDL content, shown as text. In development, the content plugin sends
// changed content to the page, which applies it between ticks with reloadContent, so a saved KDL file changes the
// live warden without a page reload. The E2 browser check does exactly that.

import { createSim } from 'display-engine/core';
import { findByName, loadLevel, reloadContent, type CompiledContent } from 'display-engine/content';
import { content } from './content.gen.ts';
import { Announced, Banner, game, Health, Regen } from './sim/game.ts';

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
}
// A token made once per page load: if the page reloads, the token changes, which the browser check looks for.
const pageLoad = Math.random().toString(36).slice(2);
const hook: TestHook = { ready: false, info: { pageLoad } };
(globalThis as { __engineTest?: TestHook }).__engineTest = hook;

const sim = createSim({ content, plugins: [game], tickRate: content.game.tickRate });
let announcement = '';
sim.on(Announced, (e) => { announcement = content.text(e.text); });
loadLevel(sim.world, content.game.startLevel ?? 'yard');

let pending: CompiledContent | undefined;
let reloads = 0;
if (import.meta.hot) {
  import.meta.hot.on('display-engine:content', (data: CompiledContent) => { pending = data; });
  import.meta.hot.on('display-engine:content-error', (lines: string[]) => { console.warn(lines.join('\n')); });
}

const title = document.querySelector('#title')!;
const state = document.querySelector('#state')!;

function show(): void {
  const w = findByName(sim.world, 'warden');
  const health = sim.world.get(w, Health);
  const info = {
    pageLoad,
    reloads,
    tick: sim.world.tick,
    hp: health?.hp ?? null,
    max: health?.max ?? null,
    rate: sim.world.get(w, Regen)?.rate ?? null,
    name: content.text(sim.world.get(w, Banner)?.text ?? ''),
    announcement,
  };
  title.textContent = content.game.title;
  state.textContent = JSON.stringify(info, null, 2);
  hook.info = info;
  hook.ready = true;
}

function frame(): void {
  if (pending !== undefined) {
    const result = reloadContent(sim, pending);
    pending = undefined;
    if (result.needsPageReload) location.reload();
    reloads++;
  }
  sim.tick();
  show();
  requestAnimationFrame(frame);
}
frame();
