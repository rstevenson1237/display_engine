// Broken copies of a kit, for the tests that prove a contract's checks have teeth (docs/design/E23-contract-trial.md
// section 4). A copy is the kit's own source with a line or a few changed.

import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The file, the text to change, which it must hold exactly once, and what to put there. */
export type Change = [file: string, find: string, put: string];

/** Makes broken copies of a kit's simulation half, given as a path under `src/` such as `kit-tps/sim`. */
export function brokenKit(kit: string) {
  const src = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const out = path.resolve(src, '../../../.session', `teeth-${kit.replaceAll('/', '-')}-${process.pid}`);
  return {
    /** Removes every copy. */
    clear: (): void => rmSync(out, { recursive: true, force: true }),
    /** Copies the kit with the changes made, and returns the path of the copy's `plugin.ts`. */
    copy(rule: string, changes: Change[]): string {
      const dir = path.join(out, rule);
      mkdirSync(dir, { recursive: true });
      cpSync(path.join(src, kit), dir, { recursive: true });
      for (const name of readdirSync(dir)) {
        if (name.endsWith('.test.ts')) { rmSync(path.join(dir, name)); continue; }
        let text = readFileSync(path.join(dir, name), 'utf8');
        for (const [file, find, put] of changes) {
          if (file !== name) continue;
          if (text.split(find).length !== 2) throw new Error(`${rule}: ${file} must hold this text once, so update the broken copy: ${find}`);
          text = text.replace(find, () => put);
        }
        writeFileSync(path.join(dir, name), text.replaceAll("from '../../", `from '${src}/`));
      }
      return path.join(dir, 'plugin.ts');
    },
  };
}
