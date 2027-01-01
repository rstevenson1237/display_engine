// The contract's text and its checks name the same rules (docs/design/E33-first-person-modules.md).

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FIRST_PERSON_CONTRACT } from '../sim/index.ts';
import { firstPersonChecks } from './index.ts';

const text = readFileSync(new URL('../../../../contracts/first-person/SKILL.md', import.meta.url), 'utf8');

it('every rule in the text has one check', () => {
  const rules = [...text.matchAll(/^- \*\*([A-Z]\d+)\*\*/gm)].map((m) => m[1]!);
  expect(rules).toEqual(firstPersonChecks.map((c) => c.rule));
});

it('the text gives the version in the code', () => {
  expect(text).toContain(`**Version:** ${FIRST_PERSON_CONTRACT} `);
});
