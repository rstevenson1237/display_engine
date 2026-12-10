// The budgets overlay (docs/design/E16-effects-and-performance.md section 1.7): what the last frames cost against the
// level's `budget` record, shown with `?debug=1` and read by checks through `state`.

import { type DataOf } from '../core/index.ts';
import { type ClientPart, type ClientPlugin, type Engine } from '../render/index.ts';
import { BudgetKind } from '../scene/index.ts';

export type Budget = DataOf<typeof BudgetKind.schema>;

/** What the frames cost, over the last `window` frames, and which budgets they break. */
export interface BudgetState {
  /** The budget record in use: the level's id, or `default`. */
  record: string;
  budget: Budget;
  calls: number;
  triangles: number;
  textures: number;
  /** Mean milliseconds a tick took, over the ticks of the window. */
  tickMs: number;
  /** Mean milliseconds between frames, over the window. In manual mode, the time between `advance` calls. */
  frameMs: number;
  /** The names of the budgets broken: `calls`, `triangles`, `textures`, `tick-ms`, `frame-ms`. */
  over: string[];
}

export interface BudgetOverlayOptions {
  /** Show the overlay. Default: when the page address has `debug=1`. */
  show?: boolean;
  /** Frames to average over. Default 60. */
  window?: number;
}

export interface BudgetOverlay extends ClientPlugin {
  /** The last frame's numbers; undefined before the first frame. */
  readonly state: BudgetState | undefined;
}

/** The budget that applies to a level: the record named after it, else `default`. */
export function budgetOf(engine: Engine): { record: string; budget: Budget } {
  const content = engine.content;
  const record = engine.level !== '' && content.has(BudgetKind, engine.level) ? engine.level : 'default';
  return { record, budget: content.get(BudgetKind, record) };
}

const STYLE = 'position:fixed;bottom:8px;right:8px;z-index:50;padding:6px 8px;background:rgba(10,12,16,0.85);'
  + 'color:#e8e8e8;font:12px/1.4 ui-monospace,monospace;border:1px solid #444;border-radius:4px;white-space:pre;'
  + 'pointer-events:none';

export function budgetOverlay(options: BudgetOverlayOptions = {}): BudgetOverlay {
  let state: BudgetState | undefined;
  const size = Math.max(1, options.window ?? 60);
  return {
    name: 'budget-overlay',
    get state() { return state; },
    client(engine: Engine): ClientPart {
      const show = options.show ?? new URLSearchParams(globalThis.location?.search ?? '').get('debug') === '1';
      const doc = engine.canvas.ownerDocument;
      let box: HTMLElement | undefined;
      if (show) {
        box = doc.createElement('div');
        box.className = 'de-budget-overlay';
        box.style.cssText = STYLE;
        doc.body.appendChild(box);
      }
      const ticks: number[] = [];
      const frames: number[] = [];
      let lastTick = engine.world.tick;
      let lastAt = -1;
      const push = (list: number[], v: number): void => {
        list.push(v);
        if (list.length > size) list.shift();
      };
      const mean = (list: number[]): number => (list.length === 0 ? 0 : list.reduce((a, b) => a + b, 0) / list.length);
      return {
        frameEnd() {
          const now = performance.now();
          if (lastAt >= 0) push(frames, now - lastAt);
          lastAt = now;
          const ran = engine.world.tick - lastTick;
          lastTick = engine.world.tick;
          if (ran > 0) push(ticks, engine.timings.ticks / ran);
          const stats = engine.stats();
          const { record, budget } = budgetOf(engine);
          const tickMs = mean(ticks), frameMs = mean(frames);
          const over: string[] = [];
          if (stats.calls > budget.calls) over.push('calls');
          if (stats.triangles > budget.triangles) over.push('triangles');
          if (stats.textures > budget.textures) over.push('textures');
          if (tickMs > budget.tickMs) over.push('tick-ms');
          if (frameMs > budget.frameMs) over.push('frame-ms');
          state = {
            record, budget, calls: stats.calls, triangles: stats.triangles, textures: stats.textures, tickMs, frameMs, over,
          };
          if (box === undefined) return;
          const line = (name: string, value: string, limit: string, bad: boolean): string =>
            `${bad ? '!' : ' '} ${name.padEnd(9)} ${value.padStart(9)} / ${limit}`;
          box.textContent = [
            `budget ${record}  ${engine.quality}`,
            line('frame ms', frameMs.toFixed(1), budget.frameMs.toFixed(1), over.includes('frame-ms')),
            line('tick ms', tickMs.toFixed(2), budget.tickMs.toFixed(1), over.includes('tick-ms')),
            line('calls', String(stats.calls), String(budget.calls), over.includes('calls')),
            line('triangles', String(stats.triangles), String(budget.triangles), over.includes('triangles')),
            line('textures', String(stats.textures), String(budget.textures), over.includes('textures')),
            `  batches ${stats.batches}, instances ${stats.instances}, lamp shadows ${stats.localShadows}`,
          ].join('\n');
          box.style.borderColor = over.length > 0 ? '#e05040' : '#444';
        },
        dispose() {
          box?.remove();
        },
      };
    },
  };
}
