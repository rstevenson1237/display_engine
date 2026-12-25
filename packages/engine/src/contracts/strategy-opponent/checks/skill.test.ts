// The contract's text and its checks name the same rules (docs/design/E29-strategy-contract.md).

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { STRATEGY_OPPONENT_CONTRACT } from '../sim/index.ts';
import { strategyOpponentChecks } from './index.ts';

const text = readFileSync(new URL('../../../../contracts/strategy-opponent/SKILL.md', import.meta.url), 'utf8');

it('every rule in the text has one check', () => {
  const rules = [...text.matchAll(/^- \*\*([A-Z]\d+)\*\*/gm)].map((m) => m[1]!);
  expect(rules).toEqual(strategyOpponentChecks.map((c) => c.rule));
});

it('the text gives the version in the code', () => {
  expect(text).toContain(`**Version:** ${STRATEGY_OPPONENT_CONTRACT} `);
});
