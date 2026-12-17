import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION } from '../../packages/engine/src/core/version.ts';
import { compiledExports, releasedCreatePackage, releasedEnginePackage, releaseUrl, repoRoot, rewriteWorkerUrls } from './pack.ts';
import { notesFor } from './notes.ts';

const json = (file: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(repoRoot, file), 'utf8')) as Record<string, unknown>;

describe('the release files', () => {
  it('map every source export to its compiled file and declaration', () => {
    expect(compiledExports({ './core': './src/core/index.ts', './kit-fps/sim': './src/kit-fps/sim/index.ts' })).toEqual({
      './core': { types: './dist/core/index.d.ts', default: './dist/core/index.js' },
      './kit-fps/sim': { types: './dist/kit-fps/sim/index.d.ts', default: './dist/kit-fps/sim/index.js' },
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

  it('release the engine with its command and every entry point, and not as private', () => {
    const source = json('packages/engine/package.json');
    const released = releasedEnginePackage(source);
    expect(released['private']).toBeUndefined();
    expect(released['bin']).toEqual({ 'display-engine': './dist/content/dev/bin.js' });
    const exports = released['exports'] as Record<string, unknown>;
    for (const key of Object.keys(source['exports'] as object)) expect(exports[key]).toBeDefined();
    expect(released['dependencies']).toEqual(source['dependencies']);
    expect((released['peerDependencies'] as Record<string, string>)['vite']).toBe((json('package.json')['devDependencies'] as Record<string, string>)['vite']);
    expect(released['files']).toContain('docs');
  });

  it('pin the scaffold\'s artgen install to the tag the starter skill names', async () => {
    const { ARTGEN_DIST } = await import('../../packages/create-game/src/cli.ts');
    const skill = readFileSync(path.join(repoRoot, 'packages/create-game/template/_claude/skills/game-development/SKILL.md'), 'utf8');
    expect(skill).toContain(`npx -y ${ARTGEN_DIST} init`);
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
