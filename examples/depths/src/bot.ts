// The depths' scripted player: the first-person contract's bot (docs/design/E12-levels-from-maps.md section 7), which walks
// to each level's `far` anchor, plus the one thing it cannot know by itself: in the hall the door opens from the
// pressure plate, so it walks to the plate first. Tests run it every tick; the page runs it once a frame with `?bot=1`.

import { type World } from 'display-engine/core';
import { findByName, LevelState } from 'display-engine/content';
import { Door } from 'display-engine/kit-common/sim';
import { FirstPersonBot, type BotSend } from 'display-engine/contracts/first-person/sim';
import { firstPerson } from './first-person.ts';

export type { BotSend };

export class DepthsBot {
  readonly bot = new FirstPersonBot(firstPerson.player, { goal: 'far' });
  #goal = 'far';

  get state(): string { return `${this.#goal}:${this.bot.state}`; }
  get yaw(): number { return this.bot.yaw; }
  get pitch(): number { return this.bot.pitch; }

  step(world: World, send: BotSend): void {
    let goal = 'far';
    if (world.resource(LevelState).level === 'hall') {
      const door = world.get(findByName(world, 'hall-door'), Door);
      if (door !== undefined && !door.open) goal = 'plate';
    }
    if (goal !== this.#goal) { this.#goal = goal; this.bot.goTo(goal); }
    this.bot.step(world, send);
  }
}
