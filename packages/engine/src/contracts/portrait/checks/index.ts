// The portrait contract's checks (docs/design/E27-asset-contracts.md section 4), one for each rule in contracts/portrait/SKILL.md that a machine
// can judge. They run on every portrait that the game's makers make.

import { pictureProblems, type PictureMaker, type Pixels } from '../../../makers/index.ts';
import { contrast } from '../../../ui/theme.ts';
import { assetsOf, colorsIn, difference, pairs, percent, sharedChecks, type Asset, type GameAssets } from '../../assets.ts';
import { must, type ContractCheck } from '../../checking.ts';

type Portrait = Asset<PictureMaker>;

const check = (rule: string, name: string, run: (portraits: Portrait[]) => void): ContractCheck<GameAssets<PictureMaker>> =>
  ({ rule, name, run: async (game) => run(assetsOf(game)) });

const viewsOf = (p: Portrait): [string, Pixels][] => Object.entries(p.made.views);
/** The expression that a portrait is known by. */
const faceOf = (p: Portrait): Pixels => p.made.views[p.brief.states[0]!] ?? viewsOf(p)[0]![1];

/** The part of a picture around its eyes. */
function eyesIn(view: Pixels, [x, y]: readonly [number, number]): Uint8Array {
  const wide = Math.round(view.width * 0.2), high = Math.max(1, Math.round(view.height * 0.06));
  const out: number[] = [];
  for (let r = Math.max(0, Math.round(y) - high); r <= Math.min(view.height - 1, Math.round(y) + high); r++) {
    for (let c = Math.max(0, Math.round(x) - wide); c <= Math.min(view.width - 1, Math.round(x) + wide); c++) {
      out.push(...view.data.subarray((r * view.width + c) * 4, (r * view.width + c) * 4 + 4));
    }
  }
  return Uint8Array.from(out);
}

export const portraitChecks: ContractCheck<GameAssets<PictureMaker>>[] = [
  ...sharedChecks<PictureMaker>({
    what: 'portrait', problems: pictureProblems, file: (made) => made,
    colors: function* (made) { for (const v of Object.values(made.views)) yield* colorsIn(v.data); },
    brief: [
      { says: 'how tall it is on the screen, in pixels', holds: (b) => b.pixels > 0 },
      { says: 'which expressions it has, in states', holds: (b) => b.states.length > 0 },
      { says: 'what it must show at a glance, in reads', holds: (b) => b.reads !== '' },
    ],
  }),
  check('P1', 'every portrait has the same size', (portraits) => {
    const first = portraits[0] === undefined ? undefined : viewsOf(portraits[0])[0]![1];
    for (const p of portraits) {
      for (const [view, { width, height }] of viewsOf(p)) {
        must(width === first!.width && height === first!.height, `${p.name}: "${view}" is ${width} by ${height}, and ${portraits[0]!.name} is ${first!.width} by ${first!.height}`);
      }
    }
  }),
  check('P2', 'the game shows its pixels whole', (portraits) => {
    for (const p of portraits) {
      const { height } = faceOf(p);
      must(p.brief.pixels % height === 0, `${p.name} is ${height} pixels tall and shown ${p.brief.pixels} tall, so its pixels come out uneven`);
    }
  }),
  check('P3', 'it has the expressions that its brief asks for, and they differ', (portraits) => {
    for (const p of portraits) {
      for (const state of p.brief.states) must(p.made.views[state] !== undefined, `${p.name} has no expression "${state}", which its brief asks for`);
      for (const [[a, one], [b, two]] of pairs(viewsOf(p))) {
        const share = difference(one, two);
        must(share >= 0.002, `${p.name}: "${a}" and "${b}" differ in ${percent(share)} of the picture, so nobody can tell them apart`);
      }
    }
  }),
  check('P4', 'its eyes are where every portrait has them', (portraits) => {
    const eyes = portraits.map((p) => {
      const at = p.made.points?.['eyes'];
      must(at !== undefined, `${p.name} does not say where its eyes are, in the point "eyes"`);
      for (const [view, pixels] of viewsOf(p)) {
        const colors = [...new Set(colorsIn(eyesIn(pixels, at)))];
        const clear = colors.some((c) => contrast(c, colors[0]!) >= 1.5);
        must(clear, `${p.name}: nothing that looks like eyes is drawn at the point "eyes" in "${view}"`);
      }
      return at[1] / faceOf(p).height;
    });
    must(Math.max(...eyes, 0) - Math.min(...eyes, 1) <= 0.08, `the eyes are ${percent(Math.max(...eyes) - Math.min(...eyes))} of the picture higher in one portrait than in another`);
  }),
  check('P5', 'every expression is the same person', (portraits) => {
    for (const p of portraits) {
      for (const [[a, one], [b, two]] of pairs(viewsOf(p))) {
        const share = difference(one, two);
        must(share <= 0.4, `${p.name}: ${percent(share)} of the picture differs between "${a}" and "${b}", which is another picture`);
      }
    }
  }),
  check('P6', 'no two portraits look alike', (portraits) => {
    for (const [a, b] of pairs(portraits)) {
      const share = difference(faceOf(a), faceOf(b));
      must(share >= 0.1, `${a.name} and ${b.name} differ in ${percent(share)} of the picture, so they look like one person`);
    }
  }),
];
