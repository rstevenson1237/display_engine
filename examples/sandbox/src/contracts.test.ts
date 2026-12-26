// The sandbox's makers follow the asset contracts (docs/design/E27-asset-contracts.md), on the sandbox's own records.

import { describe, it } from 'vitest';
import { iconChecks } from 'display-engine/contracts/icon/checks';
import { modelChecks } from 'display-engine/contracts/model/checks';
import { portraitChecks } from 'display-engine/contracts/portrait/checks';
import { spriteChecks } from 'display-engine/contracts/sprite/checks';
import { content } from './content.gen.ts';
import { icons } from './makers/icon/index.ts';
import { models } from './makers/model/index.ts';
import { portraits } from './makers/portrait/index.ts';
import { sprites } from './makers/sprite/index.ts';

describe('the sandbox\'s models', () => { for (const c of modelChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: models, content })); });
describe('the sandbox\'s sprites', () => { for (const c of spriteChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: sprites, content })); });
describe('the sandbox\'s portraits', () => { for (const c of portraitChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: portraits, content })); });
describe('the sandbox\'s icons', () => { for (const c of iconChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: icons, content })); });
