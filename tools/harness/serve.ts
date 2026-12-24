// Serves an example game for browser checks and the session tool. It builds the example with Vite, then serves the
// build with Vite's preview server on a free port, so checks run the same files a player would get.

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createServer, preview, type PreviewServer } from 'vite';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export interface ServedExample {
  name: string;
  url: string;
  close(): Promise<void>;
}

/** The example games in examples/, by folder name. */
export function listExamples(): string[] {
  const dir = path.join(repoRoot, 'examples');
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(dir, d.name, 'index.html')))
    .map((d) => d.name)
    .sort();
}

export async function serveExample(name: string, opts: { build?: boolean } = {}): Promise<ServedExample> {
  if (!listExamples().includes(name)) {
    throw new Error(`No example called "${name}". Examples: ${listExamples().join(', ')}`);
  }
  const root = path.join(repoRoot, 'examples', name);
  if (opts.build !== false) await build({ root, logLevel: 'warn' });
  const server: PreviewServer = await preview({
    root,
    logLevel: 'warn',
    preview: { port: 0, host: '127.0.0.1', strictPort: false, open: false },
  });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error(`The preview server for "${name}" did not report a URL`);
  return {
    name,
    url,
    // Vite's own close also ends open connections. The HTTP server's close waits for them, and a browser can hold a spare one
    // that never carries a request, so it would wait for as long as the page is open.
    close: () => server.close(),
  };
}

/**
 * Serves an example with Vite's development server, for checks that need development features such as content
 * reload. Plugins in the example's vite.config.ts run as they do for `npm run dev`.
 */
export async function serveExampleDev(name: string): Promise<ServedExample> {
  if (!listExamples().includes(name)) {
    throw new Error(`No example called "${name}". Examples: ${listExamples().join(', ')}`);
  }
  const root = path.join(repoRoot, 'examples', name);
  const server = await createServer({
    root,
    logLevel: 'warn',
    server: { port: 0, host: '127.0.0.1', strictPort: false, open: false },
  });
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error(`The development server for "${name}" did not report a URL`);
  return { name, url, close: () => server.close() };
}
