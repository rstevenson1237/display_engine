// The contract's text and its checks name the same rules (docs/design/E33-first-person-modules.md).

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FPS_ENEMY_CONTRACT } from '../sim/index.ts';
import { fpsEnemyChecks } from './index.ts';

const text = readFileSync(new URL('../../../../contracts/fps-enemy/SKILL.md', import.meta.url), 'utf8');

it('every rule in the text has one check', () => {
  const rules = [...text.matchAll(/^- \*\*([A-Z]\d+)\*\*/gm)].map((m) => m[1]!);
  expect(rules).toEqual(fpsEnemyChecks.map((c) => c.rule));
});

it('the text gives the version in the code', () => {
  expect(text).toContain(`**Version:** ${FPS_ENEMY_CONTRACT} `);
});
