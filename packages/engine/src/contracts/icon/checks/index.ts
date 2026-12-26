// The icon contract's checks (docs/design/E27-asset-contracts.md section 4), one for each rule in contracts/icon/SKILL.md that a machine can judge.
// They run on every icon that the game's makers make.

import { pictureProblems, type PictureMaker, type Pixels } from '../../../makers/index.ts';
import { themeOf } from '../../../theme/index.ts';
import { contrast } from '../../../ui/theme.ts';
import { assetsOf, colorsIn, difference, extentOf, pairs, percent, sharedChecks, type Asset, type GameAssets } from '../../assets.ts';
import { must, type ContractCheck } from '../../checking.ts';

type Icon = Asset<PictureMaker>;

const check = (rule: string, name: string, run: (icons: Icon[], game: GameAssets<PictureMaker>) => void): ContractCheck<GameAssets<PictureMaker>> =>
  ({ rule, name, run: async (game) => run(assetsOf(game), game) });

const viewsOf = (i: Icon): [string, Pixels][] => Object.entries(i.made.views);

export const iconChecks: ContractCheck<GameAssets<PictureMaker>>[] = [
  ...sharedChecks<PictureMaker>({
    what: 'icon', problems: pictureProblems, file: (made) => made,
    colors: function* (made) { for (const v of Object.values(made.views)) yield* colorsIn(v.data); },
    brief: [
      { says: 'how tall it is on the screen, in pixels', holds: (b) => b.pixels > 0 },
      { says: 'what it must show at a glance, in reads', holds: (b) => b.reads !== '' },
    ],
  }),
  check('I1', 'every icon is square and has the same size', (icons) => {
    const size = icons[0] === undefined ? 0 : viewsOf(icons[0])[0]![1].width;
    for (const i of icons) {
      for (const [view, { width, height }] of viewsOf(i)) must(width === size && height === size, `${i.name}: "${view}" is ${width} by ${height}, and the first icon is ${size} wide`);
    }
  }),
  check('I2', 'the game shows its pixels whole', (icons) => {
    for (const i of icons) {
      const { height } = viewsOf(i)[0]![1];
      must(i.brief.pixels % height === 0, `${i.name} is ${height} pixels tall and shown ${i.brief.pixels} tall, so its pixels come out uneven`);
    }
  }),
  check('I3', 'it fills its square', (icons) => {
    for (const i of icons) {
      for (const [view, pixels] of viewsOf(i)) {
        const { left, right, top, bottom, count } = extentOf(pixels);
        const size = pixels.width;
        const longest = count === 0 ? 0 : Math.max(right - left, bottom - top) + 1;
        must(longest >= size * 0.7, `${i.name}: "${view}" is ${longest} pixels across in a square of ${size}, so it looks smaller than the others`);
        const beside = Math.max(Math.abs((left + right + 1) / 2 - size / 2), Math.abs((top + bottom + 1) / 2 - size / 2));
        must(beside <= size * 0.1, `${i.name}: "${view}" is ${beside} pixels off the middle of its square`);
      }
    }
  }),
  check('I4', 'its edge is clear', (icons) => {
    for (const i of icons) {
      for (const [view, pixels] of viewsOf(i)) {
        const { left, right, top, bottom } = extentOf(pixels);
        must(left > 0 && top > 0 && right < pixels.width - 1 && bottom < pixels.height - 1, `${i.name}: "${view}" touches the edge of its square, so it looks cut off`);
      }
    }
  }),
  check('I5', 'no two icons need colour to be told apart', (icons) => {
    for (const [a, b] of pairs(icons)) {
      const share = difference(viewsOf(a)[0]![1], viewsOf(b)[0]![1], true);
      must(share >= 0.1, `${a.name} and ${b.name} differ in ${percent(share)} of their shape and brightness, so only colour tells them apart`);
    }
  }),
  check('I6', 'it stands out from the panel', (icons, game) => {
    const { panel } = themeOf(game.content);
    for (const i of icons) {
      for (const [view, pixels] of viewsOf(i)) {
        const colors = [...colorsIn(pixels.data)];
        const share = colors.filter((c) => contrast(c, panel) >= 3).length / Math.max(1, colors.length);
        must(share >= 0.3, `${i.name}: ${percent(share)} of "${view}" stands out from the theme's panel, where icons are shown`);
      }
    }
  }),
];
