// Contracts in a game repo (docs/design/E30-contracts-in-games.md): `display-engine contract list|add|sync|check`. A game keeps a
// copy of each contract's text as a skill, and says in contracts.json which version it is and which rules its module does
// not meet.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The file in a game's root that lists the contracts it has taken. */
export const CONTRACTS_FILE = 'contracts.json';

/** The engine's contracts, beside src/ in this repo and beside dist/ in the released package. */
export const ENGINE_CONTRACTS = fileURLToPath(new URL('../../../contracts', import.meta.url));

interface Half {
  /** The type of this half, exported by the contract. */
  type: string;
  /** What a game's file exports it as. */
  export: string;
}

interface ExampleHalf {
  /** The file in the example's folder that exports this half. */
  file: string;
  export: string;
  /** The export is a function that makes the module from the game's modules for the contracts in `needs`, in that order. */
  call?: boolean;
}

/** What `contracts/<name>/contract.json` holds: the names that the command writes into a game. */
export interface ContractManifest {
  /** The export of `display-engine/contracts/<name>/checks`. */
  checks: string;
  /**
   * An asset contract (docs/design/E27-asset-contracts.md section 5): the module is a list of makers, its type comes from
   * `display-engine/contracts/<name>`, and the checks run on it together with the game's content.
   */
  assets?: boolean;
  /** The half that the checks run on. Its type comes from `display-engine/contracts/<name>/sim`. */
  module: Half;
  /** The page half, whose type comes from `display-engine/contracts/<name>`. */
  view?: Half;
  /** Contracts whose modules this one builds on. A game takes those first. */
  needs?: string[];
  /** A module to copy. `source` is its folder in the engine repo, which packing copies to `contracts/<name>/example/`. */
  example?: {
    source: string;
    /** For an asset contract: the KDL file in the engine repo with the example's records and briefs. Packing copies it as `example/content.kdl`. */
    content?: string;
    module: ExampleHalf;
    view?: ExampleHalf;
  };
}

/** One of the engine's contracts. */
export interface Contract {
  name: string;
  version: number;
  /** The first sentence of the skill's description. */
  summary: string;
  /** The skill's name, which is its folder in a game's .claude/skills/. */
  skill: string;
  /** The whole of SKILL.md. */
  text: string;
  /** The rule numbers in the text, such as `S2`. */
  rules: string[];
  manifest: ContractManifest;
  /** The folder of the example module, when the package holds one. */
  example: string | undefined;
}

/** What a game says about one contract it has taken. Paths are relative to the game's root, with `/`. */
export interface TakenContract {
  /** The version of the copied text. */
  version: number;
  /** A hash of the text as it was copied, which tells an edit by hand from an engine update. */
  text: string;
  module: string;
  test: string;
  /** Rules the module does not meet, each with the reason. */
  exceptions: Record<string, string>;
}

export type TakenContracts = Record<string, TakenContract>;

/** An example's records and briefs, in its folder in the released package. */
export const EXAMPLE_CONTENT = 'content.kdl';

const slashed = (file: string): string => file.split(path.sep).join('/');
/** Git may change line endings, so they do not count as an edit. */
const plain = (text: string): string => text.replace(/\r\n/g, '\n');
/** The hash of a contract's text that contracts.json holds. */
export const hashOf = (text: string): string => createHash('sha256').update(plain(text)).digest('hex').slice(0, 16);

/** Reads one contract from its folder. Throws when its SKILL.md lacks a part that the command needs. */
export function readContract(dir: string): Contract {
  const name = path.basename(dir);
  const text = readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
  const part = (what: string, pattern: RegExp): string => {
    const found = pattern.exec(plain(text))?.[1];
    if (found === undefined) throw new Error(`contracts/${name}/SKILL.md has no ${what}`);
    return found.trim();
  };
  const example = path.join(dir, 'example');
  return {
    name,
    version: Number(part('version line ("- **Version:** 1")', /^- \*\*Version:\*\* (\d+)\b/m)),
    summary: part('description', /^description: (.+?)(?:(?<=\.) .*)?$/m),
    skill: part('name', /^name: ([a-z0-9-]+)$/m),
    text,
    rules: [...plain(text).matchAll(/^- \*\*([A-Z]\d+)\*\*/gm)].map((m) => m[1]!),
    manifest: JSON.parse(readFileSync(path.join(dir, 'contract.json'), 'utf8')) as ContractManifest,
    example: existsSync(example) ? example : undefined,
  };
}

/** Every contract in a folder of contracts, by name. */
export function engineContracts(dir = ENGINE_CONTRACTS): Map<string, Contract> {
  const names = existsSync(dir) ? readdirSync(dir).sort().filter((n) => existsSync(path.join(dir, n, 'SKILL.md'))) : [];
  return new Map(names.map((n) => [n, readContract(path.join(dir, n))]));
}

/** The contract called `name`. Throws with the names there are. */
export function findContract(contracts: ReadonlyMap<string, Contract>, name: string): Contract {
  const found = contracts.get(name);
  if (found === undefined) throw new Error(`This engine has no contract "${name}". It has: ${[...contracts.keys()].join(', ') || 'none'}.`);
  return found;
}

/** The contracts a game has taken; none when it has no contracts.json. */
export function readTaken(root: string): TakenContracts {
  const file = path.join(root, CONTRACTS_FILE);
  if (!existsSync(file)) return {};
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${CONTRACTS_FILE} is not JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObject(data)) throw new Error(`${CONTRACTS_FILE} must hold an object with one entry for each contract`);
  for (const [name, entry] of Object.entries(data)) {
    const whole = isObject(entry) && typeof entry['version'] === 'number' && typeof entry['text'] === 'string'
      && typeof entry['module'] === 'string' && typeof entry['test'] === 'string'
      && isObject(entry['exceptions']) && Object.values(entry['exceptions']).every((why) => typeof why === 'string');
    if (!whole) throw new Error(`${CONTRACTS_FILE}: "${name}" needs version, text, module, test, and exceptions (rule: "reason")`);
  }
  return data as TakenContracts;
}

function writeTaken(root: string, taken: TakenContracts): void {
  const sorted = Object.fromEntries(Object.entries(taken).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(path.join(root, CONTRACTS_FILE), `${JSON.stringify(sorted, null, 2)}\n`);
}

const skillFile = (c: Contract): string => `.claude/skills/${c.skill}/SKILL.md`;

function write(root: string, file: string, text: string): void {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

/** How a game's copy of a contract's text stands against the installed engine's. */
export type CopyState = 'current' | 'missing' | 'edited' | 'behind';

export function copyState(root: string, c: Contract, entry: TakenContract): CopyState {
  const file = path.join(root, skillFile(c));
  if (!existsSync(file)) return 'missing';
  const copy = hashOf(readFileSync(file, 'utf8'));
  const engine = hashOf(c.text);
  if (copy !== entry.text && copy !== engine) return 'edited';
  return copy === engine && entry.text === engine && entry.version === c.version ? 'current' : 'behind';
}

/** An import path from one file of the game to another. */
function importPath(from: string, to: string): string {
  const relative = path.posix.relative(path.posix.dirname(from), to);
  return relative.startsWith('.') ? relative : `./${relative}`;
}

/** The test file that runs a contract's checks on the game's module. */
export function testText(c: Contract, module: string, test: string): string {
  const { checks, module: half, assets = false } = c.manifest;
  // An asset contract is checked on every record that the game has.
  const content = assets ? `import { content } from '${importPath(test, 'src/content.gen.ts')}';\n` : '';
  const subject = assets ? `{ makers: ${half.export}, content }` : half.export;
  return `// Runs the ${c.name} contract's checks on this game's module. The rules are in ${skillFile(c)}.
// A rule under "exceptions" in ${CONTRACTS_FILE} is expected to fail. If it passes, take the exception out.

import { describe, it } from 'vitest';
import { ${checks} } from 'display-engine/contracts/${c.name}/checks';
import contracts from '${importPath(test, CONTRACTS_FILE)}';
${content}import { ${half.export} } from '${importPath(test, module)}';

const exceptions: Record<string, string> = contracts['${c.name}'].exceptions;

describe('the ${c.name} ${assets ? 'makers' : 'module'}', () => {
  for (const c of ${checks}) {
    const run = c.rule in exceptions ? it.fails : it;
    run(\`\${c.rule} \${c.name}\`, () => c.run(${subject}), 60_000);
  }
});
`;
}

export interface AddOptions {
  /** Copy the engine's example module too. */
  example?: boolean;
  /** The game's module file. Default `src/<name>.ts`. */
  module?: string;
}

/**
 * Takes a contract into a game: its text, its entry in contracts.json and the test that runs its checks, and the example
 * module when asked. Returns the files written. Throws, having written nothing, when that would overwrite a file or the game
 * has not taken a contract that this one needs.
 */
export function addContract(root: string, c: Contract, contracts: ReadonlyMap<string, Contract>, options: AddOptions = {}): string[] {
  const taken = readTaken(root);
  if (taken[c.name] !== undefined) throw new Error(`This game already follows ${c.name}. To copy its text again: display-engine contract sync`);
  const needs = c.manifest.needs ?? [];
  const missing = needs.filter((name) => taken[name] === undefined);
  if (missing.length > 0) throw new Error(`${c.name} builds on ${missing.join(' and ')}. Take that first: display-engine contract add ${missing[0]!}`);
  const module = path.posix.normalize(slashed(options.module ?? `src/${c.name}.ts`));
  if (path.isAbsolute(module) || module.startsWith('..') || !module.endsWith('.ts')) throw new Error(`--module must name a .ts file inside the game, not ${module}`);
  const base = module.slice(0, -'.ts'.length);
  const test = `${base}.contract.test.ts`;
  const files = new Map<string, string>([[skillFile(c), c.text]]);
  if (!existsSync(path.join(root, test))) files.set(test, testText(c, module, test));

  if (options.example === true) {
    const { example, module: half, view } = c.manifest;
    if (example === undefined || c.example === undefined) throw new Error(`This engine package holds no example module for ${c.name}`);
    if (existsSync(path.join(root, base))) throw new Error(`${base}/ is already there: the example would go in it`);
    const line = (from: ExampleHalf, name: string): string => {
      const source = `./${path.posix.basename(base)}/${from.file}`;
      if (from.call === true) {
        const parts = needs.map((need) => ({ name: findContract(contracts, need).manifest.module.export, file: importPath(module, taken[need]!.module) }));
        const imports = parts.map((p) => `import { ${p.name} } from '${p.file}';\n`).join('');
        return `${imports}import { ${from.export} } from '${source}';\n\nexport const ${name} = ${from.export}(${parts.map((p) => p.name).join(', ')});\n`;
      }
      const names = from.export === name ? name : `${from.export} as ${name}`;
      return `export { ${names} } from '${source}';\n`;
    };
    files.set(module, `// Which ${c.name} module this game uses. The rest of the game knows it only through the contract.\n\n${line(example.module, half.export)}`);
    if (view !== undefined && example.view !== undefined) {
      files.set(`${base}-view.ts`, `// The page half of this game's ${c.name} module: see ${path.posix.basename(module)}.\n\n${line(example.view, view.export)}`);
    }
  }

  if (options.example === true && existsSync(path.join(c.example!, EXAMPLE_CONTENT))) {
    files.set(`content/${c.name}.kdl`, readFileSync(path.join(c.example!, EXAMPLE_CONTENT), 'utf8'));
  }

  for (const [file, text] of files) {
    const full = path.join(root, file);
    if (existsSync(full) && plain(readFileSync(full, 'utf8')) !== plain(text)) throw new Error(`${file} is already there, and is not what this would write`);
  }
  for (const [file, text] of files) write(root, file, text);
  const written = [...files.keys()];
  if (options.example === true) {
    cpSync(c.example!, path.join(root, base), { recursive: true, filter: (file) => path.basename(file) !== EXAMPLE_CONTENT });
    written.push(`${base}/`);
  }
  taken[c.name] = { version: c.version, text: hashOf(c.text), module, test, exceptions: {} };
  writeTaken(root, taken);
  return [...written, CONTRACTS_FILE];
}

/** What is wrong with the contracts a game has taken, one line each. */
export function contractProblems(root: string, contracts: ReadonlyMap<string, Contract>): string[] {
  const problems: string[] = [];
  const taken = readTaken(root);
  for (const [name, entry] of Object.entries(taken)) {
    const c = contracts.get(name);
    if (c === undefined) {
      problems.push(`${CONTRACTS_FILE}: this engine has no contract "${name}"`);
      continue;
    }
    const state = copyState(root, c, entry);
    if (state === 'missing') problems.push(`${skillFile(c)} is missing: run display-engine contract sync`);
    if (state === 'edited') {
      problems.push(`${skillFile(c)} was edited by hand. Contracts change only in the engine: send the change with`
        + ` display-engine feedback "<title>" --contract ${name}, then run display-engine contract sync --force to drop the edit`);
    }
    if (state === 'behind') {
      const versions = entry.version === c.version ? `its text changed, still version ${c.version}` : `version ${entry.version} here, ${c.version} in the engine`;
      problems.push(`${skillFile(c)} is not the installed engine's (${versions}): run display-engine contract sync`);
    }
    for (const need of c.manifest.needs ?? []) if (taken[need] === undefined) problems.push(`${CONTRACTS_FILE}: ${name} builds on ${need}, which this game has not taken`);
    if (!existsSync(path.join(root, entry.test))) problems.push(`${CONTRACTS_FILE}: ${name} has no test ${entry.test}, so nothing runs its checks`);
    for (const [rule, why] of Object.entries(entry.exceptions)) {
      if (!c.rules.includes(rule)) problems.push(`${CONTRACTS_FILE}: ${name} has no rule ${rule}, but there is an exception for it`);
      if (why.trim() === '') problems.push(`${CONTRACTS_FILE}: the exception for ${name} ${rule} needs a reason`);
    }
  }
  return problems;
}

/** Copies the installed engine's texts into the game. Returns what it did, and what it refused to do. */
export function syncContracts(root: string, contracts: ReadonlyMap<string, Contract>, force = false): { done: string[]; refused: string[] } {
  const taken = readTaken(root);
  const done: string[] = [];
  const refused: string[] = [];
  for (const [name, entry] of Object.entries(taken)) {
    const c = contracts.get(name);
    if (c === undefined) {
      refused.push(`${name}: this engine has no such contract`);
      continue;
    }
    const state = copyState(root, c, entry);
    if (state === 'current') continue;
    if (state === 'edited' && !force) {
      refused.push(`${skillFile(c)} was edited by hand: report the change first (display-engine feedback "<title>" --contract ${name}), or drop it with --force`);
      continue;
    }
    write(root, skillFile(c), c.text);
    done.push(entry.version === c.version
      ? `wrote ${skillFile(c)} (version ${c.version})`
      : `wrote ${skillFile(c)}: version ${entry.version} is now ${c.version}. Run npm test to see which rules the module no longer meets`);
    entry.version = c.version;
    entry.text = hashOf(c.text);
  }
  if (done.length > 0) writeTaken(root, taken);
  return { done, refused };
}

/** The engine's contracts and what this game follows, as lines to print. */
export function listLines(root: string, contracts: ReadonlyMap<string, Contract>): string[] {
  const taken = readTaken(root);
  const lines: string[] = [];
  for (const c of contracts.values()) {
    const entry = taken[c.name];
    lines.push(`${c.name}, version ${c.version}: ${c.summary}`);
    if (entry === undefined) {
      lines.push(`  not used here. To take it: display-engine contract add ${c.name}${c.example === undefined ? '' : ' [--example]'}`);
      continue;
    }
    const written = existsSync(path.join(root, entry.module)) ? '' : ', which is not written yet';
    lines.push(`  this game follows version ${entry.version} with ${entry.module}${written}`);
    for (const [rule, why] of Object.entries(entry.exceptions)) lines.push(`  does not meet ${rule}: ${why}`);
  }
  for (const name of Object.keys(taken)) if (!contracts.has(name)) lines.push(`${name}: this game follows it, but the engine no longer has it`);
  return lines;
}

const USAGE = `display-engine contract list
display-engine contract add <name> [--example] [--module <file>]
display-engine contract sync [--force]
display-engine contract check`;

/** Runs `display-engine contract …`. Returns the exit code. */
export function contractCommand(args: readonly string[], root: string, dir = ENGINE_CONTRACTS): number {
  const [command, ...rest] = args;
  const log = (line: string): void => { console.log(line); };
  const usage = (): number => {
    console.error(USAGE);
    return 2;
  };
  try {
    const contracts = engineContracts(dir);
    if (command === 'list' && rest.length === 0) {
      for (const line of listLines(root, contracts)) log(line);
      return 0;
    }
    if (command === 'check' && rest.length === 0) {
      const problems = contractProblems(root, contracts);
      for (const p of problems) log(p);
      log(problems.length > 0 ? `Contracts: ${problems.length} problem(s).` : `Contracts: ${Object.keys(readTaken(root)).length} followed, no problems.`);
      return problems.length > 0 ? 1 : 0;
    }
    if (command === 'sync' && rest.every((a) => a === '--force')) {
      const { done, refused } = syncContracts(root, contracts, rest.length > 0);
      for (const line of [...done, ...refused]) log(line);
      if (done.length + refused.length === 0) log('Every contract is the installed engine\'s.');
      return refused.length > 0 ? 1 : 0;
    }
    if (command === 'add') {
      const options: AddOptions = {};
      const names: string[] = [];
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i]!;
        if (a === '--example') options.example = true;
        else if (a === '--module' && rest[i + 1] !== undefined) options.module = rest[++i]!;
        else if (a.startsWith('-')) return usage();
        else names.push(a);
      }
      if (names.length !== 1) return usage();
      const c = findContract(contracts, names[0]!);
      for (const file of addContract(root, c, contracts, options)) log(`wrote ${file}`);
      const { module, view, assets = false } = c.manifest;
      const file = readTaken(root)[c.name]!.module;
      if (!existsSync(path.join(root, file))) {
        log(`Next: read ${skillFile(c)} and write ${file}, which exports ${module.export}, ${assets ? '' : 'a '}${module.type} from display-engine/contracts/${c.name}${assets ? '' : '/sim'}.`);
        if (view !== undefined) log(`Its page half is ${view.export}, a ${view.type} from display-engine/contracts/${c.name}.`);
        log('npm test fails until the module is there and passes every check.');
      } else {
        log(`npm test now runs the contract's checks on ${file}.`);
      }
      if (assets) log(`List them in content.config.ts as makers: ${module.export}, or makers: [...${module.export}, ...others]. Then run npm run art:sync.`);
      return 0;
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
  return usage();
}
