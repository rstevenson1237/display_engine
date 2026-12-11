// The release tool (docs/design/E17-packaging.md section 2). Runs from the repo root.
//
//   npm run release:pack                      build both packages into .release/ and pack them as .tgz files
//   npm run release:notes -- <version> [out]  print (or write to out) CHANGELOG.md's section for <version>
//
// The release workflow (.github/workflows/release.yml) runs both when a `v<version>` tag is pushed.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pack, repoRoot } from './pack.ts';
import { notesFor } from './notes.ts';

const [command, ...args] = process.argv.slice(2);
if (command === 'pack') {
  const result = pack();
  console.log(`Packed display-engine ${result.version}:`);
  console.log(`  ${path.relative(repoRoot, result.engine)}`);
  console.log(`  ${path.relative(repoRoot, result.create)}`);
} else if (command === 'notes') {
  const [version, out] = args;
  if (version === undefined) {
    console.error('Name the version: npm run release:notes -- 0.1.0');
    process.exitCode = 2;
  } else {
    const notes = notesFor(readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8'), version.replace(/^v/, ''));
    if (out === undefined) console.log(notes);
    else writeFileSync(out, `${notes}\n`);
  }
} else {
  console.error('Use: release:pack, or release:notes -- <version> [out]');
  process.exitCode = 2;
}
