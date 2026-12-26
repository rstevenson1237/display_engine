// The middle of the review page is a part of its own for each sort of asset (docs/design/E26-review-page.md section 6). This is what they share.

import { type ReviewItem } from './approvals.ts';
import { type Brief } from './brief.ts';

/** What the page gives a part. */
export interface PartOptions<Item extends ReviewItem, Kept> {
  item: Item;
  /** The approved version, when it is not the one the game has now. */
  older: ({ key: string; date: string } & Kept) | undefined;
  brief: Brief | undefined;
  /** Shows a message at the top of the page. */
  say(message: string): void;
}

export interface Part {
  /** Lines under the asset's name: what plays it, or why the approved version cannot be shown. */
  about: string[];
  /** The sections to show, first the asset itself, then what is known about it. */
  sections: HTMLElement[];
  details: HTMLElement[];
  /** Resolves when the asset can be seen or heard. */
  ready: Promise<void>;
  /** Draws again, for a change of the browser's colour scheme. */
  redraw(): void;
  dispose(): void;
}

/** The title of each version that a part shows. */
export const titles = (older: { date: string } | undefined): { now: string; before: string } =>
  ({ now: 'As it is now', before: older === undefined ? '' : `As approved on ${older.date}` });
