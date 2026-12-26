// The content and art commands, shared by the engine repo's scripts (cli.ts, artgen/dev/cli.ts) and the
// `display-engine` command a game repo runs (bin.ts, docs/design/E17-packaging.md section 3).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileRegistry } from '../compile.ts';
import { formatError, formatWarning } from '../errors.ts';
import { compileGame, outputsOf, staleFiles, writeChanged, type ContentConfig } from './node.ts';
import { contentReference } from '../reference.ts';
import { scenePlugin } from '../../scene/index.ts';
import { inputContent } from '../../input/kinds.ts';
import { physicsContent } from '../../physics/kinds.ts';
import { uiContent } from '../../ui/kinds.ts';
import { themeProblems } from '../../ui/theme.ts';
import { ThemeKind, type Theme } from '../../theme/index.ts';
import { APPROVAL_FILES, approvalWarnings, parseAnswers } from '../../review/approvals.ts';
import { briefWarnings } from '../../review/brief.ts';
import { audioContent } from '../../audio/kinds.ts';
import { readArt } from './art.ts';
import { makeFiles, madeStale, writeMade } from './makers.ts';
import { importInNode, readApprovals, reviewItems, saveReview } from './review.ts';
import { artgenState, artLayerFile, runArtgenExport } from '../../artgen/dev/node.ts';

/** Which games a command covers. */
export interface Games {
  /** Where printed paths start. */
  root: string;
  /** Each game's folder: the folder that holds its `content.config.ts`. */
  dirs: string[];
  /** Also write the engine's own content reference here (the engine repo's docs/content-reference.md). */
  engineReference?: string;
}

const log = (line: string): void => { console.log(line); };

async function configOf<T>(dir: string): Promise<T> {
  return ((await import(pathToFileURL(path.join(dir, 'content.config.ts')).href)) as { default: T }).default;
}

/**
 * `check`: compile every game's content, print each error as `file:line:column CODE message`, and count the generated
 * files that are stale. `build`: compile and write them. Returns the exit code.
 */
export async function contentCommand(command: 'check' | 'build', games: Games): Promise<number> {
  const { root } = games;
  let failed = 0;
  const files = new Map<string, string>();
  if (games.engineReference !== undefined) {
    files.set(games.engineReference, contentReference(compileRegistry([scenePlugin, physicsContent, inputContent, uiContent, audioContent])));
  }
  for (const dir of games.dirs) {
    const config = await configOf<ContentConfig>(dir);
    const result = compileGame(dir, config, root);
    for (const w of result.warnings) log(formatWarning(w));
    for (const e of result.errors) log(formatError(e));
    if (result.content === undefined) {
      failed += result.errors.length;
      continue;
    }
    for (const [file, text] of outputsOf(dir, config, result)) files.set(file, text);
    log(`${path.relative(root, dir) || '.'}: content compiles (hash ${result.content.hash})`);
    const name = path.relative(root, dir) || '.';
    for (const [id, theme] of Object.entries(result.content.kinds[ThemeKind.name] ?? {})) {
      for (const w of themeProblems(theme as Theme, `theme "${id}"`)) log(`${name}: contrast warning: ${w}`);
    }
    // Whether an asset is good is a person's to say, so an unapproved one is a warning (E20, E26). A broken file or painter is an error.
    try {
      const art = await readArt(dir, config, result.content, importInNode);
      const items = reviewItems(result.content, art);
      const warnings = [...approvalWarnings(items, readApprovals(dir)), ...briefWarnings(result.content, items)];
      for (const w of warnings) log(`${name}: review warning: ${w}`);
    } catch (err) {
      log(`${name}: ${err instanceof Error ? err.message : String(err)}`);
      failed++;
    }
  }
  if (command === 'build') {
    for (const file of writeChanged(files)) log(`wrote ${path.relative(root, file)}`);
  } else {
    for (const file of staleFiles(files)) {
      log(`${path.relative(root, file)} is out of date: run the content build`);
      failed++;
    }
  }
  if (failed > 0) {
    log(`Content: ${failed} problem(s).`);
    return 1;
  }
  log(`Content: ${games.dirs.length} game(s) checked, no problems.`);
  return 0;
}

/** The makers' half of `art sync` and `art check` for one game (docs/design/E27-asset-contracts.md section 3). Returns the number of problems. */
function makersCommand(command: 'check' | 'sync', dir: string, config: ContentConfig, root: string): number {
  const name = path.relative(root, dir) || '.';
  try {
    const made = makeFiles(dir, config);
    if (made === undefined) {
      log(`${name}: the makers' records have errors: run the content check`);
      return 1;
    }
    if (command === 'sync') {
      for (const file of writeMade(made)) log(`${existsSync(file) ? 'wrote' : 'deleted'} ${path.relative(root, file)}`);
      return 0;
    }
    const { changed, left } = madeStale(made);
    for (const file of changed) log(`${path.relative(root, file)} is not what its maker makes now: run art:sync`);
    for (const file of left) log(`${path.relative(root, file)} is made by no maker any more: run art:sync`);
    return changed.length + left.length;
  } catch (err) {
    log(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

/**
 * `sync`: for every game whose content.config.ts has an `art` section, run artgen's export when the game has artgen
 * installed, then write the generated art layer. `check`: count the art layers that differ. Returns the exit code.
 */
export async function artCommand(command: 'check' | 'sync', games: Games): Promise<number> {
  const { root } = games;
  let problems = 0;
  let checked = 0;
  for (const dir of games.dirs) {
    const config = await configOf<ContentConfig>(dir);
    if (config.art === undefined && config.makers === undefined) continue;
    checked++;
    const name = path.relative(root, dir) || '.';
    problems += makersCommand(command, dir, config, root);
    if (config.art === undefined) continue;
    if (command === 'sync' && runArtgenExport(dir)) log(`${name}: ran artgen export --models`);
    else if (command === 'sync' && artgenState(dir) === 'unlocked') log(`${name}: artgen has no locked art direction yet, so there is nothing to export`);
    const { file, text } = artLayerFile(dir, config.art, root);
    const current = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
    if (current === text) {
      log(`${name}: art layer is current`);
    } else if (command === 'sync') {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
      log(`wrote ${path.relative(root, file)}`);
    } else {
      log(`${path.relative(root, file)} is out of date: run art:sync`);
      problems++;
    }
  }
  if (problems > 0) {
    log(`Art: ${problems} problem(s).`);
    return 1;
  }
  log(`Art: ${checked} game(s) checked, no problems.`);
  return 0;
}

/**
 * `review`: saves a reviewer's answers, copied from a published review page (docs/design/E26-review-page.md), in the approvals
 * files of the game they name. Returns the exit code: 1 when an answer was refused.
 */
export async function reviewCommand(text: string, games: Games): Promise<number> {
  const { root } = games;
  try {
    const { game } = parseAnswers(text);
    const titles: string[] = [];
    for (const dir of games.dirs) {
      const config = await configOf<ContentConfig>(dir);
      titles.push(config.title);
      if (config.title !== game) continue;
      const { content, errors } = compileGame(dir, config, root);
      if (content === undefined) {
        for (const e of errors) log(formatError(e));
        return 1;
      }
      const { applied, refused, wrote } = saveReview(dir, content, await readArt(dir, config, content, importInNode), game, text);
      for (const r of refused) log(`refused: ${r}`);
      const files = (wrote.length > 0 ? wrote : Object.keys(APPROVAL_FILES)).map((f) => path.relative(root, path.join(dir, f)));
      log(`${files.join(', ')}: ${applied} answer(s) saved, ${refused.length} refused.`);
      return refused.length > 0 ? 1 : 0;
    }
    log(`No game has the title "${game}". Known: ${titles.join(', ')}.`);
  } catch (err) {
    log(err instanceof Error ? err.message : String(err));
  }
  return 1;
}
