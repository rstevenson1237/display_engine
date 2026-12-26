// Sounds and tunes in the theme's style (docs/design/E25-theme-record.md section 2): which style wins, and that keys do not change
// with where a style is written.

import { describe, expect, it } from 'vitest';
import { compileContent } from '../content/compile.ts';
import { formatError } from '../content/errors.ts';
import { type CompiledContent } from '../content/index.ts';
import { listenItems } from './approvals.ts';
import { styleIn } from './generated.ts';
import { audioContent } from './kinds.ts';

function compiled(text: string): CompiledContent {
  const { content, errors } = compileContent([{ name: 'game', files: [{ path: 'a.kdl', text }] }], [audioContent]);
  expect(errors.map(formatError)).toEqual([]);
  return content!;
}

describe('the style of a sound', () => {
  const SOUND = 'sound "clash" {\n strike "metal"\n}\ntune "air" {\n layer "pad" instrument="pad"\n}\n';
  const THEMED = 'theme "default" {\n sound key="D" roughness=0.4\n}\n';
  const keys = (text: string): string[] => listenItems(compiled(SOUND + text)).map((i) => i.key);

  it('is the style of what names none, below any sound-style', () => {
    const style = (text: string, id = '') => styleIn(compiled(text).kinds, id);
    expect(style(THEMED)).toMatchObject({ key: 'D', roughness: 0.4, scale: 'major' });
    expect(style(`${THEMED}sound-style "default" key="E"`)).toMatchObject({ key: 'E', roughness: 0.3 });
    expect(style(`${THEMED}sound-style "bright" key="A"`, 'bright')).toMatchObject({ key: 'A' });
    expect(style('')).toEqual({});
  });

  it('gives the same keys as a sound-style that says the same, so approvals hold', () => {
    expect(keys(THEMED)).toEqual(keys('sound-style "default" key="D" roughness=0.4'));
    expect(keys('')).toEqual(keys('theme "default" accent="#123456"'));
    expect(keys(THEMED)).not.toEqual(keys(''));
    expect(keys(`${THEMED}theme "other" {\n sound key="B"\n}`)).toEqual(keys(THEMED));
  });
});
