// The arena's made art follows the asset contracts (packages/engine/contracts/). Run `npm run content:build` first when a record, a brief or
// the theme changed.

import { describe, it } from 'vitest';
import { iconChecks } from 'display-engine/contracts/icon/checks';
import { modelChecks } from 'display-engine/contracts/model/checks';
import { portraitChecks } from 'display-engine/contracts/portrait/checks';
import { spriteChecks } from 'display-engine/contracts/sprite/checks';
import { content } from '../content.gen.ts';
import { sprites } from './hound.ts';
import { icons } from './icon.ts';
import { portraits } from './portrait.ts';
import { models } from './raider.ts';

describe('the arena\'s models', () => {
  for (const c of modelChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: models, content }), 60_000);
});
describe('the arena\'s sprites', () => {
  for (const c of spriteChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: sprites, content }), 60_000);
});
describe('the arena\'s portraits', () => {
  for (const c of portraitChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: portraits, content }), 60_000);
});
describe('the arena\'s icons', () => {
  for (const c of iconChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: icons, content }), 60_000);
});
