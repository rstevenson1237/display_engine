// The Vite plugin for content (data contract 5.8). At build start it compiles the game's content and writes the
// generated files. In development it watches the content folders, recompiles on a change, and sends the compiled
// content to the page as the custom event `display-engine:content`, which the page applies between ticks with
// `reloadContent`. A change to game.kdl reloads the page instead. The review page (E26) comes with it: review.ts.

import path from 'node:path';
import { type Plugin as VitePlugin } from 'vite';
import { formatError } from '../errors.ts';
import { type CompiledContent } from '../kinds.ts';
import { makeFiles, writeMade, type MadeCache } from './makers.ts';
import { reviewPlugin } from './review.ts';
import { compileGame, outputsOf, writeChanged, type ContentConfig } from './node.ts';

/** The custom HMR event that carries newly compiled content to the page. */
export const CONTENT_EVENT = 'display-engine:content';
/** The custom HMR event that carries content errors to the page, one formatted line each. */
export const CONTENT_ERROR_EVENT = 'display-engine:content-error';

/**
 * Compiles a game's content for Vite, and serves the review page (docs/design/E26-review-page.md) at `/review/` in
 * development. List it in `plugins` in `vite.config.ts`.
 */
export function contentPlugin(config: ContentConfig): VitePlugin[] {
  let root = process.cwd();
  let last: CompiledContent | undefined;
  const generated = (file: string): boolean => /content\.gen\.(json|ts)$/.test(file) || file.endsWith('content-reference.md');

  const made: MadeCache = new Map();

  const compile = () => {
    // What the makers make comes first, because the rest of the content names its records (docs/design/E27-asset-contracts.md).
    const files = config.makers === undefined ? undefined : makeFiles(root, config, made);
    if (files !== undefined) writeMade(files);
    const result = compileGame(root, config);
    if (result.content !== undefined) writeChanged(outputsOf(root, config, result));
    return result;
  };

  const review = reviewPlugin({ config, content: () => last });
  return [{
    name: 'display-engine-content',
    // The engine's generation worker is a module worker that imports artgen-generate only when a recipe job comes
    // (E7 design note 9), which needs module workers in the build too. A game's own setting wins.
    //
    // In a game repo the engine is a package under node_modules, which Vite would pre-bundle into one file. That breaks
    // `new URL('./worker.js', import.meta.url)`, so the generation worker never starts: the engine is left out of
    // pre-bundling (docs/design/E17-packaging.md section 3.3). In the engine repo it is a linked workspace, never
    // pre-bundled, so this changes nothing there.
    config(user) {
      const out: { worker?: { format: 'es' }; optimizeDeps?: { exclude: string[] } } = {};
      if (user.worker?.format === undefined) out.worker = { format: 'es' };
      if (!(user.optimizeDeps?.include ?? []).includes('display-engine')) out.optimizeDeps = { exclude: ['display-engine'] };
      return out;
    },
    configResolved(resolved) {
      root = resolved.root;
    },
    buildStart() {
      const result = compile();
      if (result.content === undefined) this.error(`content has errors:\n${result.errors.map(formatError).join('\n')}`);
      last = result.content;
    },
    configureServer(server) {
      const dirs = config.layers.map((l) => path.resolve(root, l));
      server.watcher.add(dirs);
      // Saving a file can fire more than one event, the first while the file is still empty, so wait for quiet.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onChange = (file: string): void => {
        if (!/\.(kdl|json|gltf|glb)$/.test(file) || !dirs.some((d) => file.startsWith(d + path.sep))) return;
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(recompile, 80);
      };
      const recompile = (): void => {
        timer = undefined;
        let result: ReturnType<typeof compile>;
        try {
          result = compile();
        } catch (err) {
          // A maker failed on what was saved.
          const lines = [err instanceof Error ? err.message : String(err)];
          server.config.logger.error(lines[0]!);
          server.ws.send({ type: 'custom', event: CONTENT_ERROR_EVENT, data: lines });
          return;
        }
        if (result.content === undefined) {
          const lines = result.errors.map(formatError);
          server.config.logger.error(`content has errors:\n${lines.join('\n')}`);
          server.ws.send({ type: 'custom', event: CONTENT_ERROR_EVENT, data: lines });
          return;
        }
        const gameChanged = last !== undefined && JSON.stringify(last.kinds['game']) !== JSON.stringify(result.content.kinds['game']);
        last = result.content;
        if (gameChanged) server.ws.send({ type: 'full-reload' });
        else server.ws.send({ type: 'custom', event: CONTENT_EVENT, data: result.content });
      };
      server.watcher.on('change', onChange);
      server.watcher.on('add', onChange);
      server.watcher.on('unlink', onChange);
    },
    handleHotUpdate(ctx) {
      // The plugin sends content itself; the generated files and KDL sources must not trigger Vite's own reload.
      if (generated(ctx.file) || ctx.file.endsWith('.kdl')) return [];
      return undefined;
    },
  }, review];
}
