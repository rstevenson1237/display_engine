// `npm run lint:boundaries`: runs the boundary lint over the engine and every example game, prints each problem as
// `file:line:column  message`, and exits with 1 when there is any.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintFiles, type SourceFile } from './lint.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function tsFiles(dir: string): string[] {
  let entries: string[];
  try { entries = readdirSync(dir); } catch { return []; }
  return entries.flatMap((name) => {
    if (name === 'node_modules' || name === 'dist') return [];
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return tsFiles(full);
    return /\.(ts|tsx|mts)$/.test(name) && !name.endsWith('.d.ts') ? [full] : [];
  });
}

const dirs = [path.join(root, 'packages/engine/src'), path.join(root, 'packages/create-game/template/src')];
for (const name of readdirSync(path.join(root, 'examples'))) dirs.push(path.join(root, 'examples', name, 'src'));

const files: SourceFile[] = dirs.flatMap(tsFiles).map((full) => ({
  path: path.relative(root, full).split(path.sep).join('/'),
  text: readFileSync(full, 'utf8'),
}));
const violations = lintFiles(files);
for (const v of violations) console.log(`${v.path}:${v.line}:${v.column}  ${v.message}  [${v.rule}]`);
console.log(violations.length === 0
  ? `Boundaries: ${files.length} files checked, no problems.`
  : `Boundaries: ${violations.length} problem(s) in ${new Set(violations.map((v) => v.path)).size} file(s).`);
process.exit(violations.length === 0 ? 0 : 1);
