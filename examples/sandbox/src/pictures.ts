// The pictures that the sandbox paints in code, for the review page (docs/design/E26-review-page.md section 5). This runs in Node.

import { definePictures, type Pixels } from 'display-engine/content/node';
import { Icon, IconStyle } from './sim/game.ts';

/** Paints an icon from its rows of characters. */
function paintIcon(rows: readonly string[], colours: { ink: number; light: number }): Pixels {
  const width = Math.max(...rows.map((r) => r.length));
  const data = new Uint8ClampedArray(width * rows.length * 4);
  rows.forEach((row, y) => [...row].forEach((mark, x) => {
    if (mark !== '#' && mark !== '+') return;
    const colour = mark === '#' ? colours.ink : colours.light;
    data.set([colour >> 16, (colour >> 8) & 255, colour & 255, 255], (y * width + x) * 4);
  }));
  return { width, height: rows.length, data };
}

export default definePictures((content) => content.ids(Icon).map((id) => ({
  id: `icons/${id}`,
  views: Object.fromEntries(content.ids(IconStyle).map((style) => [style, paintIcon(content.get(Icon, id).rows, content.get(IconStyle, style))])),
})));
