// The sandbox's 2D layer content (docs/design/E8-ui-and-flow.md section 6): every theme passes the contrast check, and
// French has every English text, so switching language changes every string.

import { describe, expect, it } from 'vitest';
import { ThemeKind, themeProblems } from 'display-engine/ui';
import { content } from './content.gen.ts';
import data from './content.gen.json' with { type: 'json' };

describe('sandbox ui content', () => {
  it('every theme passes the contrast check', () => {
    const problems = content.ids(ThemeKind).flatMap((id) => themeProblems(content.get(ThemeKind, id), id));
    expect(problems).toEqual([]);
  });

  it('French has every English text, each different', () => {
    const text = (data as unknown as { text: Record<string, Record<string, string>> }).text;
    const en = text['en']!, fr = text['fr']!;
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    for (const id of Object.keys(en)) expect(fr[id], id).not.toBe(en[id]);
  });
});
