// E8 tests in Node (docs/design/E8-ui-and-flow.md section 6): the ui kinds, the settings store, the flow, the
// contrast check and control names. The page itself is covered by tests/accept/ui.spec.ts.

import { describe, expect, it } from 'vitest';
import { compileContent, loadContent } from '../content/index.ts';
import { formatError } from '../content/errors.ts';
import { scenePlugin } from '../scene/index.ts';
import { inputContent } from '../input/index.ts';
import { Flow } from './flow.ts';
import { FlowKind, ScreenKind, SettingKind, uiContent } from './kinds.ts';
import { Settings, type SettingRecord } from './settings.ts';
import { controlLabel } from './text.ts';
import { contrast, themeProblems } from './theme.ts';
import { ThemeKind } from '../theme/index.ts';

const UI = `
game title="T" language="en"
input-context "menu" blocks=#true
action "back" context="menu" { keys "Escape"; }
action "fire" context="play" { keys "Mouse0"; }
input-context "play" active=#true
language "en" {
    text "q-low" "Low"
    text "q-high" "High"
    text "title" "Paused"
    text "resume" "Resume"
}
setting "quality" type="choice" effect="quality" choice="low" {
    option "low" text="q-low"
    option "high" text="q-high"
}
setting "scale" type="range" effect="interface-scale" value=1 min=0.75 max=1.5 step=0.25
setting "calm" type="toggle" effect="reduced-motion"
setting "fire-toggle" type="toggle" effect="hold-toggle" {
    actions "fire"
}
screen "pause" title="title" {
    item "button" text="resume" do="resume"
    item "setting" target="quality"
}
theme "default"
flow "default" pause="pause" context="menu" back="back"
`;

function compile(text = UI) {
  return compileContent([{ name: 'game', files: [{ path: 'content/ui.kdl', text }] }], [scenePlugin, inputContent, uiContent]);
}

function records(): Record<string, SettingRecord> {
  const result = compile();
  expect(result.errors.map(formatError)).toEqual([]);
  const content = loadContent(result.content!);
  return Object.fromEntries(content.ids(SettingKind).map((id) => [id, content.get(SettingKind, id)]));
}

function storage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

describe('ui kinds', () => {
  it('decode screens, settings and the flow', () => {
    const content = loadContent(compile().content!);
    expect(content.get(ScreenKind, 'pause').items).toEqual([
      { type: 'button', text: 'resume', target: '', do: 'resume', value: '', anchor: 'top-left' },
      { type: 'setting', text: '', target: 'quality', do: 'none', value: '', anchor: 'top-left' },
    ]);
    expect(content.get(SettingKind, 'fire-toggle').actions).toEqual(['fire']);
    expect(content.get(FlowKind, 'default')).toMatchObject({ pause: 'pause', context: 'menu', back: 'back' });
  });

  it('reject a screen naming a missing text, and a flow naming a missing action', () => {
    const bad = compile(`${UI}\nscreen "x" title="nope"\nflow "other" back="nope-action"\n`);
    const messages = bad.errors.map(formatError).join('\n');
    expect(messages).toContain('"nope"');
    expect(messages).toContain('nope-action');
  });
});

describe('settings store', () => {
  it('reads defaults, saves only changes, and reads them back', () => {
    const s = storage();
    const a = new Settings(records(), s, 'k');
    expect([a.get('quality'), a.get('scale'), a.get('calm')]).toEqual(['low', 1, 0]);
    const heard: string[] = [];
    a.onChange((id, v) => heard.push(`${id}=${v}`));
    a.set('scale', 1.4);
    expect(a.get('scale')).toBe(1.5);
    a.step('quality', 1);
    a.step('calm', 1);
    a.set('calm', 1);
    expect(heard).toEqual(['scale=1.5', 'quality=high', 'calm=1']);
    expect(JSON.parse(s.data.get('k')!)).toEqual({ calm: 1, quality: 'high', scale: 1.5 });
    const b = new Settings(records(), s, 'k');
    expect([b.get('quality'), b.get('scale'), b.get('calm')]).toEqual(['high', 1.5, 1]);
    b.set('scale', 1);
    b.step('quality', 1);
    b.reset();
    expect(s.data.has('k')).toBe(false);
  });

  it('clamps ranges, wraps choices, and rejects values a setting does not take', () => {
    const a = new Settings(records(), undefined, 'k');
    a.step('scale', -5);
    expect(a.get('scale')).toBe(0.75);
    a.step('quality', 1);
    a.step('quality', 1);
    expect(a.get('quality')).toBe('low');
    expect(() => a.set('quality', 'ultra')).toThrow('ultra');
    expect(() => a.get('nope')).toThrow('nope');
  });

  it('drops unreadable data, unknown settings and bad values with warnings', () => {
    const s = storage();
    const warnings: string[] = [];
    s.setItem('k', '{not json');
    new Settings(records(), s, 'k', (m) => warnings.push(m));
    s.setItem('k', JSON.stringify({ gone: 1, quality: 'ultra', scale: 1.25 }));
    const a = new Settings(records(), s, 'k', (m) => warnings.push(m));
    expect(a.get('scale')).toBe(1.25);
    expect(a.get('quality')).toBe('low');
    expect(warnings).toHaveLength(3);
    expect(warnings.join('\n')).toContain('gone');
  });
});

describe('flow', () => {
  it('goes from boot through loading and menu to play, pause and back', () => {
    const f = new Flow({ menu: 'main', pause: 'pause', loading: 'loading' });
    expect([f.state, f.paused, f.top]).toEqual(['boot', true, undefined]);
    f.open('settings');
    expect(f.stack).toEqual([]);
    f.loading();
    expect([f.state, f.top]).toEqual(['loading', 'loading']);
    f.menu();
    f.open('settings');
    expect(f.stack).toEqual(['main', 'settings']);
    f.back();
    f.back();
    expect([f.state, f.stack]).toEqual(['menu', ['main']]);
    f.play();
    expect([f.paused, f.hud, f.stack]).toEqual([false, true, []]);
    f.pause();
    f.open('controls');
    expect([f.state, f.stack]).toEqual(['pause', ['pause', 'controls']]);
    f.back();
    f.back();
    expect([f.state, f.paused]).toEqual(['play', false]);
    f.open('controls');
    expect([f.state, f.stack]).toEqual(['pause', ['pause', 'controls']]);
    f.menu();
    f.resume();
    expect(f.state).toBe('menu');
  });
});

describe('theme contrast', () => {
  it('matches known WCAG ratios', () => {
    expect(contrast(0x000000, 0xffffff)).toBeCloseTo(21, 5);
    expect(contrast(0xffffff, 0xffffff)).toBe(1);
    expect(contrast(0x777777, 0xffffff)).toBeCloseTo(4.48, 2);
  });

  it('passes the default theme and names each failing pair', () => {
    const content = loadContent(compile().content!);
    expect(themeProblems(content.get(ThemeKind, 'default'))).toEqual([]);
    const grey = { ...content.get(ThemeKind, 'default'), muted: 0x555555 };
    expect(themeProblems(grey, 'grey').join('\n')).toContain('grey: muted on');
  });
});

describe('control labels', () => {
  it('shorten control names', () => {
    expect(['KeyW', 'Digit1', 'ArrowUp', 'Mouse0', 'Space', 'ShiftLeft', 'Numpad4'].map(controlLabel))
      .toEqual(['W', '1', '↑', 'M1', 'Space', 'Shift Left', 'Num 4']);
  });
});

