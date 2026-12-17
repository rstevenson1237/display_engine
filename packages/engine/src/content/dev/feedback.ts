// The feedback route from a game repo to the engine (docs/feedback.md, docs/design/E17-packaging.md section 5):
// `display-engine feedback "<title>"` writes a report to fill in under feedback/ and prints the link that opens it as
// an issue on the engine repo, with the engine's issue form picked.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ENGINE_VERSION } from '../../core/version.ts';

/** The engine repo, where game repos send what they find. */
export const ENGINE_REPOSITORY = 'rstevenson1237/display_engine';
/** The issue form for reports from game repos (.github/ISSUE_TEMPLATE/game-feedback.yml). */
export const FEEDBACK_TEMPLATE = 'game-feedback.yml';

/** A file name part from a title: lower case, words joined by `-`, at most 48 characters. */
export function slugOf(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '') || 'report';
}

/** The link that opens a new issue on the engine repo with the form picked and the title and version filled in. */
export function issueUrl(title: string, game: string, version = ENGINE_VERSION): string {
  const query = new URLSearchParams({ template: FEEDBACK_TEMPLATE, title, version, game });
  return `https://github.com/${ENGINE_REPOSITORY}/issues/new?${query.toString()}`;
}

/** The report to fill in. Its headings match the issue form's fields, so it pastes straight across. */
export function reportText(title: string, game: string, date: string, version = ENGINE_VERSION): string {
  return [
    `# ${title}`,
    '',
    `- Engine version: ${version}`,
    `- Game: ${game}`,
    `- Date: ${date}`,
    `- Node: ${process.version}`,
    '',
    '## What happened',
    '',
    'What the game did, with the module or kit involved if known.',
    '',
    '## What was expected',
    '',
    '',
    '## How to see it',
    '',
    'Steps from the main menu, or a replay bundle from the debug panel (`?debug=1`) committed beside this file. A',
    'bundle replays in the engine repo with `npm run session -- replay <file>`.',
    '',
    '## Where the cause is',
    '',
    'engine, a kit, artgen (art or maps), or not known. If artgen, say which asset or map.',
    '',
    '## Work-around in this game',
    '',
    '',
  ].join('\n');
}

/** Writes `feedback/<date>-<slug>.md` under `root` and returns its path and the issue link. Keeps an existing file. */
export function writeReport(root: string, title: string, game: string, date: string): { file: string; url: string; existed: boolean } {
  const dir = path.join(root, 'feedback');
  const file = path.join(dir, `${date}-${slugOf(title)}.md`);
  const existed = existsSync(file);
  if (!existed) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, reportText(title, game, date));
  }
  return { file, url: issueUrl(title, game), existed };
}
