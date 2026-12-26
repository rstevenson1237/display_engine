// The asset contracts' texts and checks name the same rules, and share the ones for every asset (docs/design/E27-asset-contracts.md section 4).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { iconChecks } from './icon/checks/index.ts';
import { ICON_CONTRACT } from './icon/index.ts';
import { modelChecks } from './model/checks/index.ts';
import { MODEL_CONTRACT } from './model/index.ts';
import { portraitChecks } from './portrait/checks/index.ts';
import { PORTRAIT_CONTRACT } from './portrait/index.ts';
import { spriteChecks } from './sprite/checks/index.ts';
import { SPRITE_CONTRACT } from './sprite/index.ts';

const CONTRACTS = {
  model: { checks: modelChecks, version: MODEL_CONTRACT }, sprite: { checks: spriteChecks, version: SPRITE_CONTRACT },
  portrait: { checks: portraitChecks, version: PORTRAIT_CONTRACT }, icon: { checks: iconChecks, version: ICON_CONTRACT },
};
const SHARED = ['N1', 'N2', 'R1', 'R2', 'R3', 'C1', 'C2'];

describe.each(Object.entries(CONTRACTS))('the %s contract', (name, { checks, version }) => {
  const text = readFileSync(new URL(`../../contracts/${name}/SKILL.md`, import.meta.url), 'utf8');
  const rules = [...text.matchAll(/^- \*\*([A-Z]\d+)\*\*/gm)].map((m) => m[1]!);

  it('has one check for every rule, except those for the person who looks', () => {
    expect(rules.filter((r) => !r.startsWith('V'))).toEqual(checks.map((c) => c.rule));
    expect(rules.filter((r) => r.startsWith('V')).length).toBeGreaterThan(0);
    expect(rules.slice(0, SHARED.length)).toEqual(SHARED);
  });

  it('gives the version in the code', () => {
    expect(text).toContain(`**Version:** ${version} (\`${name.toUpperCase()}_CONTRACT\`)`);
  });
});
