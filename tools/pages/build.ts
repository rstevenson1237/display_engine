// Builds every example game for a static host under one base path, plus a landing page that links to them.
// GitHub Pages serves a project site at /<repo>/, so each example's Vite `base` must be /<repo>/<example>/: the
// built HTML, scripts, workers and the examples' own `${import.meta.env.BASE_URL}assets/` URLs all start there.
//
//   node tools/pages/build.ts [--base /display_engine/] [--out _site]
//
// The base can also come from PAGES_BASE. The Pages workflow passes configure-pages' base_path.

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'vite';
import { listExamples, repoRoot } from '../harness/serve.ts';

const { values } = parseArgs({
  options: { base: { type: 'string' }, out: { type: 'string', default: '_site' } },
});

/** Makes a base path start and end with exactly one slash: "display_engine" and "/display_engine" both work. */
export function normaliseBase(raw: string): string {
  const trimmed = raw.replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? '/' : `/${trimmed}/`;
}

const base = normaliseBase(values.base ?? process.env.PAGES_BASE ?? '/display_engine/');
const out = path.resolve(repoRoot, values.out ?? '_site');

interface Built {
  name: string;
  description: string;
  levels: string[];
  /** Whether its build has a listening page (E20). */
  listen: boolean;
}

function describe(name: string): Built {
  const dir = path.join(repoRoot, 'examples', name);
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { description?: string };
  const levelsDir = path.join(dir, 'content', 'levels');
  const levels = existsSync(levelsDir)
    ? readdirSync(levelsDir).filter((f) => f.endsWith('.kdl')).map((f) => f.slice(0, -4)).sort()
    : [];
  return { name, description: pkg.description ?? '', levels, listen: existsSync(path.join(out, name, 'listen', 'index.html')) };
}

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function landing(examples: Built[]): string {
  const items = examples
    .map((e) => {
      const levels = e.levels.length > 1
        ? `<div class="levels">Levels: ${e.levels
          .map((l) => `<a href="./${e.name}/?level=${encodeURIComponent(l)}">${escape(l)}</a>`)
          .join(' · ')}</div>`
        : '';
      const listen = e.listen ? `<div class="levels"><a href="./${e.name}/listen/">Listen to its sounds</a></div>` : '';
      return `<li><a class="name" href="./${e.name}/">${escape(e.name)}</a><p>${escape(e.description)}</p>${levels}${listen}</li>`;
    })
    .join('\n      ');
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>display-engine examples</title>
    <style>
      body { font: 16px/1.5 system-ui, sans-serif; max-width: 46rem; margin: 3rem auto; padding: 0 1rem; color: #1d1f23; }
      h1 { font-size: 1.6rem; margin-bottom: 0.25rem; }
      ul { list-style: none; padding: 0; }
      li { padding: 0.9rem 0; border-bottom: 1px solid #e3e5e8; }
      .name { font-weight: 600; font-size: 1.1rem; }
      p { margin: 0.2rem 0; color: #4a4f57; }
      .levels { font-size: 0.9rem; }
      @media (prefers-color-scheme: dark) {
        body { background: #15171a; color: #e8eaed; } p { color: #a9aeb6; } li { border-color: #2a2d32; } a { color: #8ab4f8; }
      }
    </style>
  </head>
  <body>
    <h1>display-engine examples</h1>
    <p>A three.js game engine for single-player desktop browser games. Each example runs from this build of the main branch.</p>
    <ul>
      ${items}
    </ul>
  </body>
</html>
`;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const built: Built[] = [];
for (const name of listExamples()) {
  const root = path.join(repoRoot, 'examples', name);
  console.log(`Building ${name} at ${base}${name}/`);
  await build({
    root,
    base: `${base}${name}/`,
    logLevel: 'warn',
    build: { outDir: path.join(out, name), emptyOutDir: true },
  });
  built.push(describe(name));
}
writeFileSync(path.join(out, 'index.html'), landing(built));
console.log(`Wrote ${built.length} examples and the landing page to ${path.relative(repoRoot, out)}/`);
