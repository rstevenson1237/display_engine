import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { CONTRACT_TEMPLATE, contractReportText, feedbackCommand, issueUrl, reportText, slugOf, writeReport } from './feedback.ts';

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

  it('files a report on a contract under its name, version and rule, with the rules the game does not meet', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'feedback-'));
    const lines: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((line: string) => { lines.push(line); });
    const error = vi.spyOn(console, 'error').mockImplementation((line: string) => { lines.push(line); });
    try {
      expect(feedbackCommand(['Enemies block doorways', '--contract', 'third-person', '--rule', 'E3'], dir)).toBe(0);
      const url = new URL(lines.at(-1)!);
      expect(Object.fromEntries(url.searchParams)).toMatchObject({ template: CONTRACT_TEMPLATE, title: 'third-person: Enemies block doorways', rule: 'E3' });
      expect(url.searchParams.get('contract')).toMatch(/^third-person, version \d+$/);
      const [file] = readdirSync(path.join(dir, 'feedback'));
      expect(file).toMatch(/third-person-enemies-block-doorways\.md$/);
      expect(feedbackCommand(['x', '--contract', 'nope'], dir)).toBe(1);
      expect(feedbackCommand(['x', '--contract', 'third-person', '--rule', 'Q9'], dir)).toBe(1);
      expect(lines.at(-1)).toContain('no rule Q9');
      expect(feedbackCommand(['x', '--rule', 'E3'], dir)).toBe(2);
      expect(feedbackCommand(['--contract', 'third-person'], dir)).toBe(2);
      expect(readdirSync(path.join(dir, 'feedback'))).toHaveLength(1);
    } finally {
      log.mockRestore();
      error.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('gives a contract report the headings and fields of its issue form', () => {
    const text = contractReportText('T', 'g', 'd', { name: 'third-person', version: 1, exceptions: { E3: 'a pack' } });
    const form = readFileSync(fileURLToPath(new URL(`../../../../../.github/ISSUE_TEMPLATE/${CONTRACT_TEMPLATE}`, import.meta.url)), 'utf8');
    const headings = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]!);
    expect(headings).toHaveLength(5);
    for (const heading of headings) expect(form).toContain(`label: ${heading}\n`);
    for (const field of ['contract', 'rule', 'version', 'game']) expect(form).toContain(`id: ${field}\n`);
    expect(text).toContain('- E3: a pack');
  });
});
