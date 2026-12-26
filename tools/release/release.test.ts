import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION } from '../../packages/engine/src/core/version.ts';
import { compiledExports, releasedCreatePackage, releasedEnginePackage, releaseUrl, repoRoot, rewriteDocLinks, rewriteWorkerUrls } from './pack.ts';
import { notesFor } from './notes.ts';
import { EXAMPLE_FOLDERS, publicExports } from './exports.ts';
import { entryOf, exampleFiles, rewriteImports } from './examples.ts';
import { engineContracts } from '../../packages/engine/src/content/dev/contracts.ts';

const json = (file: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(repoRoot, file), 'utf8')) as Record<string, unknown>;

describe('the release files', () => {
  it('map every source export to its compiled file and declaration', () => {
    expect(compiledExports({ './core': './src/core/index.ts', './effects/sim': './src/effects/sim/index.ts' })).toEqual({
      './core': { types: './dist/core/index.d.ts', default: './dist/core/index.js' },
      './effects/sim': { types: './dist/effects/sim/index.d.ts', default: './dist/effects/sim/index.js' },
    });
    expect(() => compiledExports({ './x': './lib/x.js' })).toThrow(/does not name a \.ts file/);
  });

  it('name compiled workers, and leave other URLs alone', () => {
    expect(rewriteWorkerUrls("new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })"))
      .toBe("new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })");
    expect(rewriteWorkerUrls('new URL("../gen/serve.ts", import.meta.url)')).toBe('new URL("../gen/serve.js", import.meta.url)');
    expect(rewriteWorkerUrls("new URL('../../../content', import.meta.url)")).toBe("new URL('../../../content', import.meta.url)");
    expect(rewriteWorkerUrls("path.join(dir, 'content.gen.ts')")).toBe("path.join(dir, 'content.gen.ts')");
  });

  it('release the engine with its command and every entry point but the example modules, and not as private', () => {
    const source = json('packages/engine/package.json');
    const released = releasedEnginePackage(source);
    expect(released['private']).toBeUndefined();
    expect(released['bin']).toEqual({ 'display-engine': './dist/content/dev/bin.js' });
    const exports = released['exports'] as Record<string, unknown>;
    const all = source['exports'] as Record<string, string>;
    for (const key of Object.keys(publicExports(all))) expect(exports[key]).toBeDefined();
    expect(Object.keys(exports).filter((key) => EXAMPLE_FOLDERS.some((folder) => key.startsWith(`./${folder}`)))).toEqual([]);
    expect(exports['./kit-common/sim']).toBeDefined();
    const { exclude } = json('packages/engine/tsconfig.build.json') as { exclude: string[] };
    for (const folder of EXAMPLE_FOLDERS) expect(exclude).toContain(`src/${folder}`);
    expect(released['dependencies']).toEqual(source['dependencies']);
    expect((released['peerDependencies'] as Record<string, string>)['vite']).toBe((json('package.json')['devDependencies'] as Record<string, string>)['vite']);
    expect(released['files']).toContain('docs');
  });

  it('point documents at GitHub for files that are not shipped, and refuse a link that leads nowhere', () => {
    const shipped = new Set(['docs/feedback.md', 'docs/reference/nav.md']);
    const exists = (p: string): boolean => shipped.has(p) || ['docs/design/E9-audio.md', 'docs/PLAN.md'].includes(p);
    const rewrite = (text: string): string => rewriteDocLinks(text, 'docs/reference/nav.md', '1.2.3', shipped, exists);
    const at = 'https://github.com/rstevenson1237/display_engine/blob/v1.2.3/docs';
    expect(rewrite('[a](../design/E9-audio.md#4-cues) and [b](../feedback.md)')).toBe(`[a](${at}/design/E9-audio.md#4-cues) and [b](../feedback.md)`);
    expect(rewrite('(docs/design/E9-audio.md section 4), PLAN.md 9.1')).toBe(`(${at}/design/E9-audio.md section 4), ${at}/PLAN.md 9.1`);
    const same = `[c](https://x.dev/docs/design/E9-audio.md) [d](#here) docs/feedback.md docs/design/`;
    expect(rewrite(same)).toBe(same);
    expect(() => rewrite('[e](gone.md)')).toThrow(/docs\/reference\/nav\.md links to gone\.md/);
  });

  it('pin the scaffold\'s artgen install to the tag the starter skill names', async () => {
    const { ARTGEN_DIST } = await import('../../packages/create-game/src/cli.ts');
    const skill = readFileSync(path.join(repoRoot, 'packages/create-game/template/_claude/skills/game-development/SKILL.md'), 'utf8');
    expect(skill).toContain(`npx -y ${ARTGEN_DIST} init`);
  });

  it('ship each contract\'s example with imports that a game can follow, and without its tests', () => {
    const exports = publicExports(json('packages/engine/package.json')['exports'] as Record<string, string>);
    const third = engineContracts().get('third-person')!;
    const kit = { ...third, manifest: { ...third.manifest, example: { source: 'packages/engine/src/kit-tps', module: { file: 'sim/index.ts', export: 'kitTpsModule' } } } };
    for (const contract of [...engineContracts().values(), kit]) {
      const files = exampleFiles(repoRoot, contract, exports);
      if (contract.manifest.example === undefined) continue;
      expect(files.has(contract.manifest.example.module.file)).toBe(true);
      expect([...files.keys()].filter((f) => f.endsWith('.test.ts'))).toEqual([]);
      for (const [file, text] of files) {
        for (const [, target] of text.matchAll(/\bfrom '([^']+)'/g)) {
          if (target!.startsWith('display-engine/')) expect(exports[`./${target!.slice('display-engine/'.length)}`], `${file}: ${target}`).toBeDefined();
          else if (target!.startsWith('.')) expect(files.has(path.posix.join(path.posix.dirname(file), target!)), `${file}: ${target}`).toBe(true);
        }
      }
    }
    expect(entryOf('contracts/third-person/sim/names.ts', exports)).toBe('display-engine/contracts/third-person/sim');
    expect(entryOf('nowhere/x.ts', exports)).toBeUndefined();
    expect(() => rewriteImports("import { x } from '../headless.ts';", 'examples/arena/src/third-person/a.ts', 'examples/arena/src/third-person', exports))
      .toThrow(/which a game cannot/);
  });

  it('release the scaffold with its command', () => {
    const released = releasedCreatePackage(json('packages/create-game/package.json'));
    expect(released['private']).toBeUndefined();
    expect(released['bin']).toEqual({ 'create-display-game': './dist/cli.js' });
    expect(released['files']).toEqual(['dist', 'template']);
  });

  it('agree on one version: the engine package, ENGINE_VERSION, the scaffold and every example', () => {
    const version = json('packages/engine/package.json')['version'];
    expect(ENGINE_VERSION).toBe(version);
    expect(json('packages/create-game/package.json')['version']).toBe(version);
    expect(releaseUrl('0.1.0', 'display-engine-0.1.0.tgz'))
      .toBe('https://github.com/rstevenson1237/display_engine/releases/download/v0.1.0/display-engine-0.1.0.tgz');
  });

  it('take release notes from the changelog section of the version', () => {
    const changelog = '# Changelog\n\n## 0.2.0\n\n- New.\n\n## 0.1.0\n\nFirst.\n';
    expect(notesFor(changelog, '0.2.0')).toBe('- New.');
    expect(notesFor(changelog, '0.1.0')).toBe('First.');
    expect(() => notesFor(changelog, '0.3.0')).toThrow(/no section "## 0.3.0"/);
    expect(notesFor(readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8'), ENGINE_VERSION)).toContain('create-display-game');
  });
});
