// Animation time from ticks (docs/design/E3-render-and-art.md section 6). No clock is read: a fixed number of ticks and
// a fixed blend fraction always give the same clip time, so browser checks can compare pictures.

import { type Entity, type World } from '../core/index.ts';
import { Animator } from '../scene/index.ts';
import { type FrameInfo } from './views.ts';

/** The entity's animation state and how far into it the frame is, in seconds. `idle` at 0 without an `Animator`. */
export function animationTime(world: World, e: Entity, frame: FrameInfo): { state: string; seconds: number } {
  const a = world.get(e, Animator);
  if (a === undefined) return { state: 'idle', seconds: 0 };
  // The world's state is the state after tick `frame.tick - 1`, and the frame is drawn `alpha` of the way to the next.
  const ticks = Math.max(0, frame.tick - 1 - a.since + frame.alpha);
  return { state: a.state, seconds: ticks * frame.dt * a.rate };
}

/**
 * Follows a clip time for players that only step forwards. `changed`: the state is new, start it and advance by `step`
 * from its start. `rewound`: same state but time went backwards (after a restore), restart it and advance by `step`.
 * `same`: advance by `step`.
 */
export class ClipClock {
  state: string | undefined;
  seconds = 0;

  step(state: string, seconds: number): { change: 'same' | 'changed' | 'rewound'; step: number } {
    if (state !== this.state || seconds < this.seconds) {
      const change = state !== this.state ? 'changed' : 'rewound';
      this.state = state;
      this.seconds = seconds;
      return { change, step: seconds };
    }
    const step = seconds - this.seconds;
    this.seconds = seconds;
    return { change: 'same', step };
  }
}
