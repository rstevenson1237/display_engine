// The feedback route from a game repo to the engine (docs/feedback.md, docs/design/E17-packaging.md section 5):
// `display-engine feedback "<title>"` writes a report to fill in under feedback/ and prints the link that opens it as
// an issue on the engine repo, with the engine's issue form picked. With `--contract <name>` the report is about a contract
// (docs/design/E30-contracts-in-games.md section 4).

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ENGINE_VERSION } from '../../core/version.ts';
import { engineContracts, ENGINE_CONTRACTS, findContract, readTaken } from './contracts.ts';

/** The engine repo, where game repos send what they find. */
export const ENGINE_REPOSITORY = 'rstevenson1237/display_engine';
/** The issue form for reports from game repos (.github/ISSUE_TEMPLATE/game-feedback.yml). */
export const FEEDBACK_TEMPLATE = 'game-feedback.yml';

/** The issue form for reports on a contract (.github/ISSUE_TEMPLATE/contract-feedback.yml). */
export const CONTRACT_TEMPLATE = 'contract-feedback.yml';

/** The contract a report is about. */
export interface ReportedContract {
  name: string;
  version: number;
  rule?: string;
  /** Rules this game's module does not meet, with the reasons. */
  exceptions: Record<string, string>;
}

/** The title of a report on a contract, which starts with the contract's name. */
export function contractTitle(title: string, name: string): string {
  return title.toLowerCase().startsWith(`${name}:`) ? title : `${name}: ${title}`;
}

/** A file name part from a title: lower case, words joined by `-`, at most 48 characters. */
export function slugOf(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '') || 'report';
}

/** The link that opens a new issue on the engine repo with the form picked and the title and version filled in. */
export function issueUrl(title: string, game: string, version = ENGINE_VERSION, contract?: ReportedContract): string {
  const query = new URLSearchParams({ template: contract === undefined ? FEEDBACK_TEMPLATE : CONTRACT_TEMPLATE, title, version, game });
  if (contract !== undefined) {
    query.set('contract', `${contract.name}, version ${contract.version}`);
    if (contract.rule !== undefined) query.set('rule', contract.rule);
  }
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

/** The report on a contract to fill in: docs/contracts.md section 3, under the headings of its issue form. */
export function contractReportText(title: string, game: string, date: string, contract: ReportedContract, version = ENGINE_VERSION): string {
  const exceptions = Object.entries(contract.exceptions).map(([rule, why]) => `- ${rule}: ${why}`);
  return [
    `# ${title}`,
    '',
    `- Contract: ${contract.name}, version ${contract.version}`,
    `- Rule: ${contract.rule ?? 'none named'}`,
    `- Engine version: ${version}`,
    `- Game: ${game}`,
    `- Date: ${date}`,
    '',
    '## Kind of finding',
    '',
    'Keep one: a fault that every check missed; a rule that is unclear or silent; a rule that is wrong for this game;',
    'something built beyond the contract; a fact that cost time.',
    '',
    '## What was found',
    '',
    '',
    '## What this game does',
    '',
    'What the module chose or does instead, and how it played.',
    '',
    '## A check that would catch it',
    '',
    'For a fault: a check that fails now, if you can write one.',
    '',
    '## Rules this game does not meet',
    '',
    ...(exceptions.length > 0 ? exceptions : ['None.']),
    '',
  ].join('\n');
}

/** Writes `feedback/<date>-<slug>.md` under `root` and returns its path and the issue link. Keeps an existing file. */
export function writeReport(root: string, title: string, game: string, date: string, contract?: ReportedContract): { file: string; url: string; existed: boolean } {
  const dir = path.join(root, 'feedback');
  const file = path.join(dir, `${date}-${slugOf(title)}.md`);
  const existed = existsSync(file);
  if (!existed) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, contract === undefined ? reportText(title, game, date) : contractReportText(title, game, date, contract));
  }
  return { file, url: issueUrl(title, game, ENGINE_VERSION, contract), existed };
}

/** Runs `display-engine feedback "<title>" [--contract <name> [--rule <rule>]]`. Returns the exit code. */
export function feedbackCommand(args: readonly string[], root: string, contractsDir = ENGINE_CONTRACTS): number {
  const words: string[] = [];
  let name: string | undefined;
  let rule: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a !== '--contract' && a !== '--rule') {
      words.push(a);
      continue;
    }
    const value = args[++i];
    if (value === undefined) {
      console.error(`${a} needs a value`);
      return 2;
    }
    if (a === '--contract') name = value; else rule = value;
  }
  let title = words.join(' ').trim();
  if (title === '') {
    console.error('Give the report a title: display-engine feedback "Doors flicker in lamp light"');
    return 2;
  }
  if (rule !== undefined && name === undefined) {
    console.error('--rule needs --contract <name>');
    return 2;
  }
  try {
    let contract: ReportedContract | undefined;
    if (name !== undefined) {
      const c = findContract(engineContracts(contractsDir), name);
      if (rule !== undefined && !c.rules.includes(rule)) throw new Error(`The ${name} contract has no rule ${rule}. It has: ${c.rules.join(', ')}.`);
      contract = { name, version: c.version, exceptions: readTaken(root)[name]?.exceptions ?? {}, ...(rule === undefined ? {} : { rule }) };
      title = contractTitle(title, name);
    }
    const { file, url, existed } = writeReport(root, title, path.basename(root), new Date().toISOString().slice(0, 10), contract);
    console.log(`${existed ? 'kept' : 'wrote'} ${path.relative(root, file)}: fill it in, then open the issue:`);
    console.log(url);
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}
