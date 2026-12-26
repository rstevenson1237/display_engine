// The contract's text and its checks name the same rules (docs/design/E28-first-person-contract.md).

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FIRST_PERSON_CONTRACT } from '../sim/index.ts';
import { firstPersonChecks } from './index.ts';

const text = readFileSync(new URL('../../../../contracts/first-person/SKILL.md', import.meta.url), 'utf8');

it('every rule in the text has one check, except those for the page', () => {
  const rules = [...text.matchAll(/^- \*\*([A-Z]\d+)\*\*/gm)].map((m) => m[1]!);
  expect(rules.filter((r) => !r.startsWith('V'))).toEqual(firstPersonChecks.map((c) => c.rule));
  expect(rules.filter((r) => r.startsWith('V')).length).toBeGreaterThan(0);
});

it('the text gives the version in the code', () => {
  expect(text).toContain(`**Version:** ${FIRST_PERSON_CONTRACT} `);
});
