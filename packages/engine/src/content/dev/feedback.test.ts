import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { issueUrl, reportText, slugOf, writeReport } from './feedback.ts';

describe('engine feedback from a game repo', () => {
  it('names a report from its title', () => {
    expect(slugOf('Doors flicker in lamp light!')).toBe('doors-flicker-in-lamp-light');
    expect(slugOf('***')).toBe('report');
    expect(slugOf('a'.repeat(60)).length).toBe(48);
  });

  it('links to the engine issue form with the title, version and game filled in', () => {
    const url = new URL(issueUrl('Doors flicker', 'my-game', '0.1.0'));
    expect(url.origin + url.pathname).toBe('https://github.com/rstevenson1237/display_engine/issues/new');
    expect(Object.fromEntries(url.searchParams)).toEqual({ template: 'game-feedback.yml', title: 'Doors flicker', version: '0.1.0', game: 'my-game' });
  });

  it('writes a report whose headings match the issue form, and keeps one already there', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'feedback-'));
    try {
      const first = writeReport(dir, 'Doors flicker', 'my-game', '2026-12-11');
      expect(path.relative(dir, first.file)).toBe(path.join('feedback', '2026-12-11-doors-flicker.md'));
      expect(first.existed).toBe(false);
      const text = readFileSync(first.file, 'utf8');
      for (const heading of ['What happened', 'What was expected', 'How to see it', 'Where the cause is', 'Work-around in this game']) {
        expect(text).toContain(`## ${heading}`);
      }
      expect(writeReport(dir, 'Doors flicker', 'my-game', '2026-12-11').existed).toBe(true);
      expect(reportText('T', 'g', 'd', '9.9.9')).toContain('- Engine version: 9.9.9');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
