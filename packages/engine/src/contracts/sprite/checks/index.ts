// The sprite contract's checks (docs/design/E27-asset-contracts.md section 4), one for each rule in contracts/sprite/SKILL.md that a machine can
// judge. They run on every sprite that the game's makers make.

import { spriteProblems, type MadeSprite, type Pixels, type SpriteMaker } from '../../../makers/index.ts';
import { PackKind } from '../../../scene/index.ts';
import { assetsOf, colorsIn, difference, extentOf, mustHaveStates, pairs, percent, sharedChecks, type Asset, type GameAssets } from '../../assets.ts';
import { must, type ContractCheck } from '../../checking.ts';

const HEIGHT_SLACK = 0.1;

type Each = (a: Asset<SpriteMaker>, sprite: MadeSprite, pixelsPerMetre: number) => void;

function each(rule: string, name: string, run: Each): ContractCheck<GameAssets<SpriteMaker>> {
  return {
    rule, name,
    run: async (game) => {
      for (const a of assetsOf(game)) {
        const { pack } = a.source.maker;
        must(game.content.has(PackKind, pack), `${a.name} goes in the pack "${pack}", which has no record`);
        run(a, a.made, game.content.get(PackKind, pack).pixelsPerMetre);
      }
    },
  };
}

interface Frame extends Pixels { state: string; facing: string; n: number }

/** Every frame of a sprite, or of one state. */
function framesOf(s: MadeSprite, only?: string): Frame[] {
  return Object.entries(s.states).filter(([state]) => only === undefined || state === only).flatMap(([state, def]) =>
    def.frames.flatMap((list, f) => list.map((data, n) => ({ width: s.width, height: s.height, data, state, facing: s.facings[f]!, n }))));
}

const nameOf = (f: Frame): string => `frame ${f.n} of "${f.state}" towards ${f.facing}`;

/** The state that shows the sprite at rest. */
const restOf = (s: MadeSprite): string => (s.states['idle'] === undefined ? Object.keys(s.states)[0]! : 'idle');

const MIRROR: Record<string, string> = { e: 'w', ne: 'nw', se: 'sw', ene: 'wnw', ese: 'wsw', nne: 'nnw', sse: 'ssw' };
const mirrored = (facing: string): string => MIRROR[facing] ?? Object.entries(MIRROR).find(([, w]) => w === facing)?.[0] ?? facing;

export const spriteChecks: ContractCheck<GameAssets<SpriteMaker>>[] = [
  ...sharedChecks<SpriteMaker>({
    what: 'sprite', problems: spriteProblems, file: (made) => made,
    colors: function* (made) { for (const f of framesOf(made)) yield* colorsIn(f.data); },
    brief: [
      { says: 'how high it is, in height', holds: (b) => b.height > 0 },
      { says: 'from how many sides it is drawn, in facings', holds: (b) => b.facings > 0 },
      { says: 'which states it has, in states', holds: (b) => b.states.length > 0 },
      { says: 'what it must show at a glance, in reads', holds: (b) => b.reads !== '' },
    ],
  }),
  each('S1', 'no frame is empty or cut off', ({ name }, sprite) => {
    for (const f of framesOf(sprite)) {
      const { left, right, top, count } = extentOf(f);
      must(count > 0, `${name}: ${nameOf(f)} is empty`);
      must(left > 0 && right < f.width - 1 && top > 0, `${name}: ${nameOf(f)} touches the edge, so it looks cut off`);
    }
  }),
  each('S2', 'it is as high as its brief says', ({ name, brief }, sprite, pixelsPerMetre) => {
    const { top, bottom } = extentOf(framesOf(sprite, restOf(sprite))[0]!);
    const height = (bottom + 1 - top) / pixelsPerMetre;
    must(Math.abs(height - brief.height) <= brief.height * HEIGHT_SLACK + 0.5 / pixelsPerMetre,
      `${name} is ${height.toFixed(2)} m high at ${pixelsPerMetre} pixels a metre, and its brief says ${brief.height} m`);
  }),
  each('S3', 'it stands on its anchor', ({ name }, sprite) => {
    const [x, y] = sprite.anchor;
    for (const f of framesOf(sprite, restOf(sprite))) {
      const { left, right, bottom } = extentOf(f);
      const below = bottom + 1 - y;
      must(Math.abs(below) <= 1, `${name}: ${nameOf(f)} ends ${Math.abs(below)} pixels ${below > 0 ? 'below' : 'above'} the anchor`);
      must(left <= x && right + 1 >= x, `${name}: ${nameOf(f)} stands beside the anchor`);
    }
  }),
  each('S4', 'it is drawn from as many sides as its brief says, and they differ', ({ name, brief }, sprite) => {
    const shown = new Set(sprite.facings.flatMap((f) => [f, mirrored(f)]));
    must(brief.facings === 1 ? sprite.facings.length === 1 : shown.size === brief.facings,
      `${name} is seen from ${shown.size} sides, mirrored ones counted, and its brief says ${brief.facings}`);
    const rest = framesOf(sprite, restOf(sprite)).filter((f) => f.n === 0);
    for (const [a, b] of pairs(rest)) {
      const share = difference(a, b);
      must(share >= 0.05, `${name}: only ${percent(share)} of it differs between ${a.facing} and ${b.facing}, so nobody sees which way it faces`);
    }
  }),
  each('A1', 'it has the states that its brief asks for', ({ name, brief }, sprite) => mustHaveStates(name, brief, sprite.states)),
  each('A2', 'each state moves it', ({ name }, sprite) => {
    for (const [state, def] of Object.entries(sprite.states)) {
      if (state === 'idle' && def.durations.length === 1) continue;
      for (const facing of sprite.facings) {
        const frames = framesOf(sprite, state).filter((f) => f.facing === facing);
        const moves = frames.some((f) => difference(frames[0]!, f) > 0);
        must(moves, `${name}: every frame of "${state}" towards ${facing} is the same`);
      }
    }
  }),
  each('A3', 'it stays at its place', ({ name }, sprite) => {
    const [x, y] = sprite.anchor;
    for (const f of framesOf(sprite)) {
      const { left, right, bottom } = extentOf(f);
      const away = Math.abs((left + right + 1) / 2 - x);
      must(away <= (right + 1 - left) / 2, `${name}: ${nameOf(f)} is ${away} pixels beside the anchor, and moving it is the game's work`);
      must(bottom + 1 - y <= 1, `${name}: ${nameOf(f)} reaches ${bottom + 1 - y} pixels below the ground`);
    }
  }),
];
