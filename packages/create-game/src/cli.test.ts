import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compileGame, type ContentConfig } from 'display-engine/content/node';
import { engineUrl, fill, ownVersion, packageName, parseArgs, targetPath, titleOf, writeTemplate, type Options } from './cli.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const template = path.join(repoRoot, 'packages/create-game/template');

describe('create-display-game', () => {
  it('reads its command line', () => {
    const parsed = parseArgs(['games/Moon Base', '--title', 'Moon Base!', '--no-git']) as Options;
    expect(parsed).toMatchObject({ name: 'moon-base', title: 'Moon Base!', install: true, git: false, artgen: false });
    expect(parsed.dir).toBe(path.resolve('games/Moon Base'));
    expect(parsed.engine).toBe(engineUrl(ownVersion()));
    expect((parseArgs(['x', '--engine', 'file:/tmp/e.tgz', '--artgen', '--no-install']) as Options))
      .toMatchObject({ engine: 'file:/tmp/e.tgz', artgen: true, install: false });
    expect(parseArgs([])).toMatch(/^create-display-game <folder>/);
    expect(parseArgs(['a', 'b'])).toMatch(/Only one folder/);
    expect(parseArgs(['a', '--colour'])).toMatch(/Unknown option --colour/);
    expect(parseArgs(['a', '--title'])).toMatch(/--title needs a value/);
    expect(parsed).toMatchObject({ contracts: [], example: false });
    expect(parseArgs(['a', '--contract', 'x', '--contract', 'y', '--example'])).toMatchObject({ contracts: ['x', 'y'], example: true });
    expect(parseArgs(['a', '--contract', 'x', '--no-install'])).toMatch(/needs the engine installed/);
    expect(parseArgs(['a', '--example'])).toMatch(/--example needs --contract/);
  });

  it('makes names and titles from the folder', () => {
    expect(packageName('/x/My Cool_Game')).toBe('my-cool_game');
    expect(titleOf('/x/moon-base')).toBe('Moon Base');
    expect(engineUrl('0.1.0')).toBe('https://github.com/rstevenson1237/display_engine/releases/download/v0.1.0/display-engine-0.1.0.tgz');
  });

  it('turns top-level _ names into dot names, and fills placeholders', () => {
    expect(targetPath('_gitignore')).toBe('.gitignore');
    expect(targetPath('_github/workflows/ci.yml')).toBe('.github/workflows/ci.yml');
    expect(targetPath('src/_x.ts')).toBe('src/_x.ts');
    expect(fill('{{title}} on {{version}}, ${{ github.ref }}', { title: 'T', version: '1' })).toBe('T on 1, ${{ github.ref }}');
    expect(() => fill('{{nope}}', {})).toThrow(/unknown placeholder \{\{nope\}\}/);
  });

  it('pins the same versions as the engine repo', () => {
    const game = JSON.parse(readFileSync(path.join(template, 'package.json'), 'utf8')) as Record<string, Record<string, string>>;
    const root = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as Record<string, Record<string, string>>;
    const engine = JSON.parse(readFileSync(path.join(repoRoot, 'packages/engine/package.json'), 'utf8')) as Record<string, Record<string, string>>;
    for (const [name, version] of Object.entries(game['devDependencies']!)) expect([name, version]).toEqual([name, root['devDependencies']![name]]);
    expect(game['dependencies']!['three']).toBe(engine['peerDependencies']!['three']);
  });

  it('writes a game whose content compiles with the engine, with every placeholder filled', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'create-game-'));
    try {
      const opts = { ...(parseArgs([path.join(dir, 'moon-base'), '--no-install', '--no-git']) as Options) };
      const files = writeTemplate(opts, template);
      expect(files).toEqual(expect.arrayContaining(['.gitignore', '.npmrc', '.github/workflows/deploy.yml',
        '.claude/skills/game-development/SKILL.md', 'CLAUDE.md', 'content.config.ts', 'src/main.ts']));
      const game = opts.dir;
      for (const file of files) {
        if (/\.(png|wasm)$/.test(file)) continue;
        expect(readFileSync(path.join(game, file), 'utf8')).not.toMatch(/\{\{\w+\}\}/);
      }
      expect(readFileSync(path.join(game, 'content/game.kdl'), 'utf8')).toContain('title="Moon Base"');
      expect(() => writeTemplate(opts, template)).toThrow(/is not empty/);
      // The repo's node_modules stands in for the installed packages.
      symlinkSync(path.join(repoRoot, 'node_modules'), path.join(game, 'node_modules'), 'dir');
      const config = ((await import(pathToFileURL(path.join(game, 'content.config.ts')).href)) as { default: ContentConfig }).default;
      const result = compileGame(game, config);
      expect(result.errors).toEqual([]);
      expect((result.content!.kinds['game']![''] as { startLevel: string }).startLevel).toBe('start');
      expect(Object.keys(result.content!.kinds['level'] ?? {})).toEqual(['start']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps no generated files in the template', () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : [n]);
    const names = walk(template);
    expect(names.filter((n) => n.startsWith('content.gen') || n === 'content-reference.md' || n === 'art.kdl')).toEqual([]);
    expect(existsSync(path.join(template, 'node_modules'))).toBe(false);
  });
});
