#!/usr/bin/env node
// The `display-engine` command in a game repo (docs/design/E17-packaging.md section 3). Runs from the game's root,
// where its content.config.ts is.
//
//   display-engine content check|build   compile the game's content; check fails on errors or stale generated files
//   display-engine art check|sync        write the generated art layer from artgen's export (sync runs the export first
//                                        when artgen is installed)
//   display-engine review <file>         save the answers copied from the game's review page (- for standard input);
//                                        `audio review <file>` is its old name
//   display-engine feedback "<title>"    write a report for the engine under feedback/ and print the issue link
//   display-engine version               print the engine version

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ENGINE_VERSION } from '../../core/version.ts';
import { artCommand, contentCommand, reviewCommand, type Games } from './commands.ts';
import { rootGame } from './games.ts';
import { writeReport } from './feedback.ts';

const USAGE = `display-engine ${ENGINE_VERSION}

  display-engine content check|build
  display-engine art check|sync
  display-engine review <file>
  display-engine feedback "<title>"
  display-engine version`;

async function main(args: string[]): Promise<number> {
  const root = process.cwd();
  const [area, command] = args;
  if (area === 'version' || area === '--version') {
    console.log(ENGINE_VERSION);
    return 0;
  }
  if (area === undefined || area === 'help' || area === '--help') {
    console.log(USAGE);
    return area === undefined ? 2 : 0;
  }
  const dirs = rootGame(root);
  if (area === 'feedback') {
    const title = args.slice(1).join(' ').trim();
    if (title === '') {
      console.error('Give the report a title: display-engine feedback "Doors flicker in lamp light"');
      return 2;
    }
    const game = path.basename(root);
    const date = new Date().toISOString().slice(0, 10);
    const { file, url, existed } = writeReport(root, title, game, date);
    console.log(`${existed ? 'kept' : 'wrote'} ${path.relative(root, file)}: fill it in, then open the issue:`);
    console.log(url);
    return 0;
  }
  if (dirs.length === 0) {
    console.error(`No content.config.ts in ${root}. Run display-engine from the game's root.`);
    return 2;
  }
  const games: Games = { root, dirs };
  if (area === 'content' && (command === 'check' || command === 'build')) return contentCommand(command, games);
  if (area === 'art' && (command === 'check' || command === 'sync')) return artCommand(command, games);
  const review = area === 'review' ? command : area === 'audio' && command === 'review' ? args[2] : undefined;
  if (review !== undefined) return reviewCommand(readFileSync(review === '-' ? 0 : review, 'utf8'), games);
  console.error(`Unknown command "${args.join(' ')}".\n\n${USAGE}`);
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
