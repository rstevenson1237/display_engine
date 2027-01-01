import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addContract, contractCommand, contractProblems, copyState, ENGINE_CONTRACTS, engineContracts, listLines, neededBy, readTaken, syncContracts, testText,
  type Contract,
} from './contracts.ts';

const SKILL = '.claude/skills/third-person-contract/SKILL.md';
const contracts = engineContracts();
const third = contracts.get('third-person')!;

/** The same contracts after an engine update that changed third-person. */
function updated(version: number): Map<string, Contract> {
  return new Map([['third-person', { ...third, version, text: `${third.text}\nMore.\n` }]]);
}

let game: string;
beforeEach(() => { game = mkdtempSync(path.join(tmpdir(), 'contracts-')); });
afterEach(() => {
  rmSync(game, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const read = (file: string): string => readFileSync(path.join(game, file), 'utf8');
const put = (file: string, text: string): void => {
  mkdirSync(path.dirname(path.join(game, file)), { recursive: true });
  writeFileSync(path.join(game, file), text);
};
function setExceptions(exceptions: Record<string, string>): void {
  const taken = readTaken(game);
  taken['third-person']!.exceptions = exceptions;
  put('contracts.json', JSON.stringify(taken));
}

describe('the engine\'s contracts', () => {
  it('each have a text and a contract.json whose names exist', async () => {
    const folders = readdirSync(ENGINE_CONTRACTS);
    expect([...contracts.keys()]).toEqual(folders);
    for (const c of contracts.values()) {
      expect(c.version, c.name).toBeGreaterThan(0);
      expect(c.skill).toBe(`${c.name}-contract`);
      expect(c.rules.length).toBeGreaterThan(0);
      const { checks, module, view, modules, join } = c.manifest;
      for (const need of neededBy(c)) expect(folders).toContain(need);
      if (modules !== undefined) expect((await import(`../../contracts/${c.name}/sim/index.ts`) as Record<string, unknown>)[join!]).toBeTypeOf('function');
      const loaded = (await import(`../../contracts/${c.name}/checks/index.ts`)) as Record<string, { rule: string }[]>;
      expect(loaded[checks]?.length, `${c.name}: ${checks}`).toBeGreaterThan(0);
      for (const check of loaded[checks]!) expect(c.rules).toContain(check.rule);
      const src = path.join(ENGINE_CONTRACTS, '../src/contracts', c.name);
      const source = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(path.join(src, f), 'utf8')).join('\n');
      for (const half of [module, view]) if (half !== undefined) expect(source).toMatch(new RegExp(`export (interface|type) ${half.type}\\b`));
    }
  });
});

describe('display-engine contract add', () => {
  it('writes the text, the entry and a test, and leaves the module to the game', () => {
    expect(addContract(game, third, contracts)).toEqual([SKILL, 'src/third-person.contract.test.ts', 'contracts.json']);
    expect(read(SKILL)).toBe(third.text);
    expect(readTaken(game)['third-person']).toMatchObject({ version: third.version, module: 'src/third-person.ts', exceptions: {} });
    expect(contractProblems(game, contracts)).toEqual([]);
    expect(listLines(game, contracts).join('\n')).toContain('src/third-person.ts, which is not written yet');
    expect(() => addContract(game, third, contracts)).toThrow(/already follows third-person/);
  });

  it('puts the module and its test where the game says, and never overwrites', () => {
    put('game/fight.ts', '// mine\n');
    addContract(game, third, contracts, { module: 'game/fight.ts' });
    expect(read('game/fight.ts')).toBe('// mine\n');
    expect(read('game/fight.contract.test.ts')).toContain("from '../contracts.json'");
    expect(read('game/fight.contract.test.ts')).toContain("import { thirdPerson } from './fight.ts'");
    for (const module of ['../fight.ts', 'src/fight.js']) expect(() => addContract(path.join(game, 'other'), third, contracts, { module })).toThrow(/--module/);
  });

  it('refuses before writing anything when a file is in the way', () => {
    put(SKILL, 'something else');
    expect(() => addContract(game, third, contracts)).toThrow(/already there/);
    expect(existsSync(path.join(game, 'contracts.json'))).toBe(false);
    expect(existsSync(path.join(game, 'src'))).toBe(false);
  });

  it('copies the example and names it, under the names the game uses', () => {
    const example = path.join(game, 'example');
    put('example/sim/index.ts', 'export const kitModule = 1;\n');
    put('example/index.ts', 'export const kitView = 1;\n');
    const c: Contract = { ...third, example, manifest: { ...third.manifest, example: {
      source: 'x', module: { file: 'sim/index.ts', export: 'kitModule' }, view: { file: 'index.ts', export: 'thirdPersonView' },
    } } };
    const root = path.join(game, 'g');
    mkdirSync(root);
    addContract(root, c, contracts, { example: true });
    expect(readFileSync(path.join(root, 'src/third-person.ts'), 'utf8')).toContain("export { kitModule as thirdPerson } from './third-person/sim/index.ts';");
    expect(readFileSync(path.join(root, 'src/third-person-view.ts'), 'utf8')).toContain("export { thirdPersonView } from './third-person/index.ts';");
    expect(existsSync(path.join(root, 'src/third-person/sim/index.ts'))).toBe(true);
    const other = path.join(game, 'h');
    cpSync(path.join(root, 'src'), path.join(other, 'src'), { recursive: true });
    expect(() => addContract(other, c, contracts, { example: true })).toThrow(/already there/);
    expect(() => addContract(path.join(game, 'i'), { ...c, example: undefined }, contracts, { example: true })).toThrow(/holds no example/);
  });

  it('takes what a contract builds on with it, and makes its example from the game\'s module', () => {
    put('example/index.ts', 'export const make = (s: unknown): unknown => s;\n');
    const foe: Contract = { ...third, name: 'foe', skill: 'foe-contract', example: path.join(game, 'example'), manifest: {
      checks: 'foeChecks', module: { type: 'Foe', export: 'foe' }, needs: ['third-person'],
      example: { source: 'x', module: { file: 'index.ts', export: 'make', call: true } },
    } };
    const both = new Map([...contracts, ['foe', foe]]);
    const fresh = path.join(game, 'f');
    addContract(fresh, foe, both, { module: 'game/foe.ts' });
    expect(readTaken(fresh)).toMatchObject({ foe: { module: 'game/foe.ts' }, 'third-person': { module: 'src/third-person.ts' } });
    const root = path.join(game, 'g');
    // The engine here holds no packed example for third-person, so nothing is written.
    expect(() => addContract(root, foe, both, { example: true })).toThrow(/no example module for third-person/);
    expect(existsSync(root)).toBe(false);
    addContract(root, third, both, { module: 'game/fight.ts' });
    addContract(root, foe, both, { example: true });
    expect(readFileSync(path.join(root, 'src/foe.ts'), 'utf8')).toContain(
      "import { thirdPerson } from '../game/fight.ts';\nimport { make } from './foe/index.ts';\n\nexport const foe = make(thirdPerson);\n");
    expect(contractProblems(root, both)).toEqual([]);
    const { foe: alone } = readTaken(root);
    writeFileSync(path.join(root, 'contracts.json'), JSON.stringify({ foe: alone }));
    expect(contractProblems(root, both)).toEqual([expect.stringContaining('foe builds on third-person')]);
  });

  it('takes a package as its modules and a file that joins them, or one module alone', () => {
    const pack = contracts.get('first-person')!;
    const whole = path.join(game, 'whole');
    addContract(whole, pack, contracts);
    expect(Object.keys(readTaken(whole))).toEqual(['first-person', 'fps-enemy', 'fps-player']);
    expect(readFileSync(path.join(whole, 'src/first-person.ts'), 'utf8')).toContain("import { fpsPlayer } from './fps-player.ts';\nimport { fpsEnemy } from './fps-enemy.ts';\n\n"
      + 'export const firstPerson = firstPersonOf(fpsPlayer, fpsEnemy);');
    expect(existsSync(path.join(whole, 'src/fps-player.ts'))).toBe(false);
    expect(contractProblems(whole, contracts)).toEqual([]);

    const one = path.join(game, 'one');
    addContract(one, contracts.get('fps-enemy')!, contracts, { module: 'game/archers.ts' });
    expect(Object.keys(readTaken(one))).toEqual(['fps-enemy']);
    // The package then takes only what is not there, and joins the module that is.
    addContract(one, pack, contracts);
    expect(readFileSync(path.join(one, 'src/first-person.ts'), 'utf8')).toContain("import { fpsEnemy } from '../game/archers.ts';");
    expect(listLines(one, contracts).join('\n')).toContain('a package of fps-player and fps-enemy');

    expect(() => addContract(path.join(game, 'two'), pack, contracts, { module: 'src/fps-enemy.ts' })).toThrow(/written for two contracts/);
    expect(existsSync(path.join(game, 'two'))).toBe(false);

    const blocked = path.join(game, 'blocked');
    mkdirSync(path.join(blocked, 'src'), { recursive: true });
    writeFileSync(path.join(blocked, 'src/first-person.ts'), '// mine\n');
    expect(() => addContract(blocked, pack, contracts)).toThrow(/first-person.ts is already there/);
    expect(readdirSync(blocked)).toEqual(['src']);
  });

  it('runs an asset contract on the game\'s content, and copies the example\'s records', () => {
    put('example/index.ts', 'export const icons = [];\n');
    put('example/content.kdl', 'item "potion"\n');
    const root = path.join(game, 'g');
    const icon: Contract = { ...contracts.get('icon')!, example: path.join(game, 'example') };
    addContract(root, icon, contracts, { example: true });
    expect(readFileSync(path.join(root, 'content/icon.kdl'), 'utf8')).toBe('item "potion"\n');
    expect(readdirSync(path.join(root, 'src/icon'))).toEqual(['index.ts']);
    const test = readFileSync(path.join(root, 'src/icon.contract.test.ts'), 'utf8');
    expect(test).toContain("import { content } from './content.gen.ts'");
    expect(test).toContain('c.run({ makers: icons, content })');
    expect(contractProblems(root, contracts)).toEqual([]);
  });

  it('runs a rule with an exception as one that must fail', () => {
    expect(testText(third, 'src/a.ts', 'src/a.contract.test.ts')).toContain('c.rule in exceptions ? it.fails : it');
  });
});

describe('display-engine contract check and sync', () => {
  beforeEach(() => { addContract(game, third, contracts); });
  const state = (now = contracts): string => copyState(game, now.get('third-person')!, readTaken(game)['third-person']!);

  it('reports a copy edited by hand, and drops the edit only by force', () => {
    put(SKILL, `${third.text}\nMy own rule.\n`);
    expect(state()).toBe('edited');
    expect(contractProblems(game, contracts)).toEqual([expect.stringMatching(/edited by hand.*feedback "<title>" --contract third-person/)]);
    expect(syncContracts(game, contracts)).toMatchObject({ done: [], refused: [expect.stringContaining('edited by hand')] });
    expect(read(SKILL)).toContain('My own rule.');
    expect(state(updated(2))).toBe('edited');
    syncContracts(game, contracts, true);
    expect(read(SKILL)).toBe(third.text);
    expect(state()).toBe('current');
  });

  it('does not count line endings as an edit', () => {
    put(SKILL, third.text.replace(/\n/g, '\r\n'));
    expect(state()).toBe('current');
  });

  it('reports a text behind the engine\'s, and says when the version rose', () => {
    expect(contractProblems(game, updated(third.version))).toEqual([expect.stringContaining(`still version ${third.version}`)]);
    const next = updated(third.version + 1);
    expect(contractProblems(game, next)).toEqual([expect.stringContaining(`version ${third.version} here, ${third.version + 1} in the engine`)]);
    expect(syncContracts(game, next).done).toEqual([expect.stringContaining('Run npm test')]);
    expect(contractProblems(game, next)).toEqual([]);
    expect(readTaken(game)['third-person']!.version).toBe(third.version + 1);
  });

  it('reports a missing copy, a missing test and a contract the engine does not have', () => {
    rmSync(path.join(game, SKILL));
    rmSync(path.join(game, 'src/third-person.contract.test.ts'));
    expect(contractProblems(game, contracts)).toEqual([expect.stringContaining('is missing'), expect.stringContaining('has no test')]);
    expect(contractProblems(game, new Map())).toEqual([expect.stringContaining('no contract "third-person"')]);
  });

  it('keeps exceptions through an update, lists them, and wants a real rule and a reason', () => {
    setExceptions({ E3: 'Bosses fight as a pack' });
    expect(contractProblems(game, contracts)).toEqual([]);
    expect(listLines(game, contracts)).toContain('  does not meet E3: Bosses fight as a pack');
    syncContracts(game, updated(2));
    expect(readTaken(game)['third-person']!.exceptions).toEqual({ E3: 'Bosses fight as a pack' });
    setExceptions({ E3: ' ', Q9: 'no such rule' });
    expect(contractProblems(game, updated(2))).toEqual([expect.stringContaining('E3 needs a reason'), expect.stringContaining('no rule Q9')]);
  });

  it('exits with 1 for a problem, 2 for a wrong command, and names a broken contracts.json', () => {
    const errors: string[] = [];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation((line: string) => { errors.push(line); });
    expect(contractCommand(['check'], game)).toBe(0);
    expect(contractCommand(['list'], game)).toBe(0);
    expect(contractCommand(['sync'], game)).toBe(0);
    put(SKILL, 'mine');
    expect(contractCommand(['check'], game)).toBe(1);
    expect(contractCommand(['add'], game)).toBe(2);
    expect(contractCommand(['add', 'nope'], game)).toBe(1);
    expect(errors.at(-1)).toContain('It has: ');
    put('contracts.json', '{ "third-person": {} }');
    expect(contractCommand(['check'], game)).toBe(1);
    expect(errors.at(-1)).toContain('"third-person" needs version');
  });
});
