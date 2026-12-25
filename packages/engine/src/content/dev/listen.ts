// The listening page's half in Node (docs/design/E20-listening-page.md): the approvals file, and the page itself, which the
// content plugin serves at `listen/` in development and builds into the site for a game that asks for it.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { type Plugin as VitePlugin } from 'vite';
import {
  applyAnswer, approvalsText, LISTEN_TYPES, listenItems, noApprovals, parseAnswers, parseApprovals, type Approvals,
} from '../../audio/approvals.ts';
import { type CompiledContent } from '../kinds.ts';

/** The approvals file's name. It lies beside the game's `content.config.ts`. */
export const APPROVALS_FILE = 'audio-approvals.json';

/** A game's approvals, or none when it has no file. Throws, naming the file, when it cannot be read. */
export function readApprovals(gameDir: string): Approvals {
  const file = path.join(gameDir, APPROVALS_FILE);
  if (!existsSync(file)) return noApprovals();
  try {
    return parseApprovals(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${APPROVALS_FILE} cannot be read: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Applies the lines of a review to a game's approvals file. An answer that cannot hold is left out and reported; the others
 * are written. Returns how many were applied and a line for each that was refused.
 */
export function saveReview(gameDir: string, content: CompiledContent, title: string, text: string): { applied: number; refused: string[] } {
  const review = parseAnswers(text);
  if (review.game !== title) throw new Error(`this review is of "${review.game}", not "${title}"`);
  const items = listenItems(content);
  let approvals = readApprovals(gameDir);
  const refused: string[] = [];
  for (const answer of review.answers) {
    try {
      approvals = applyAnswer(items, approvals, answer);
    } catch (err) {
      refused.push(err instanceof Error ? err.message : String(err));
    }
  }
  const applied = review.answers.length - refused.length;
  if (applied > 0) writeFileSync(path.join(gameDir, APPROVALS_FILE), approvalsText(approvals));
  return { applied, refused };
}

/** What the page shows: the kinds that `listenItems` reads, the intensities, and the approvals. */
export interface ListenData {
  title: string;
  content: Pick<CompiledContent, 'kinds'>;
  approvals: Approvals;
}

const LISTEN_KINDS = [...LISTEN_TYPES, 'sound-style', 'theme', 'game', 'cue', 'music', 'intensity', 'audio-settings'];

export function listenData(gameDir: string, title: string, content: CompiledContent): ListenData {
  const kinds = Object.fromEntries(LISTEN_KINDS.flatMap((k) => (content.kinds[k] === undefined ? [] : [[k, content.kinds[k]]])));
  return { title, content: { kinds }, approvals: readApprovals(gameDir) };
}

const ENTRY = 'virtual:display-engine-listen';
const RESOLVED = `\0${ENTRY}`;

const html = (title: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Listen: ${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>
  </head>
  <body>
    <script type="module">import '${ENTRY}';</script>
  </body>
</html>
`;

/** The longest review the development server reads, in characters. */
const MAX_BODY = 1_000_000;

async function bodyOf(req: IncomingMessage): Promise<string> {
  req.setEncoding('utf8');
  let body = '';
  for await (const chunk of req) {
    body += chunk as string;
    if (body.length > MAX_BODY) throw new Error('the review is too long');
  }
  return body;
}

export interface ListenOptions {
  title: string;
  /** Also build the page into the site, at `listen/`. */
  build: boolean;
  /** The content as it was last compiled. */
  content(): CompiledContent | undefined;
}

/** The hooks that serve and build the page. The content plugin adds them to its own. */
export function listenPlugin(options: ListenOptions): VitePlugin {
  let root = process.cwd();
  let serving = false;
  const page = (): string => path.join(root, 'listen/index.html');
  const data = (): ListenData => {
    const content = options.content();
    if (content === undefined) throw new Error('the content has errors: see the development server');
    return listenData(root, options.title, content);
  };

  return {
    name: 'display-engine-listen',
    config(user, env) {
      root = path.resolve(user.root ?? process.cwd());
      if (!options.build || env.command !== 'build') return undefined;
      return { build: { rollupOptions: { input: { main: path.join(root, 'index.html'), listen: page() } } } };
    },
    configResolved(resolved) {
      root = resolved.root;
      serving = resolved.command === 'serve';
    },
    resolveId(id) {
      if (id === ENTRY) return RESOLVED;
      return options.build && !serving && path.resolve(id) === path.resolve(page()) ? id : undefined;
    },
    load(id) {
      if (id === RESOLVED) {
        // In development the page asks the server for its data, so that it can ask again when the content changes.
        return serving ? `import { startListening } from 'display-engine/listen';
const page = startListening({ server: import.meta.env.BASE_URL + 'listen/' });
if (import.meta.hot) {
  import.meta.hot.on('display-engine:content', () => page.reload());
  import.meta.hot.on('display-engine:content-error', (lines) => page.say('The content has errors: ' + lines.join('; ')));
}
` : `import { startListening } from 'display-engine/listen';
startListening({ data: ${JSON.stringify(data())} });
`;
      }
      return !serving && path.resolve(id) === path.resolve(page()) ? html(options.title) : undefined;
    },
    configureServer(server) {
      const base = `${server.config.base}listen`;
      const answer = async (req: IncomingMessage, res: ServerResponse, url: string): Promise<boolean> => {
        const send = (status: number, type: string, body: string): true => {
          res.statusCode = status;
          res.setHeader('Content-Type', `${type}; charset=utf-8`);
          res.setHeader('Cache-Control', 'no-store');
          res.end(body);
          return true;
        };
        if (req.method === 'GET' && url === base) {
          res.setHeader('Location', `${base}/`);
          return send(302, 'text/plain', '');
        }
        if (req.method === 'GET' && url === `${base}/`) {
          return send(200, 'text/html', await server.transformIndexHtml(`${base}/index.html`, html(options.title)));
        }
        if (req.method === 'GET' && url === `${base}/data`) return send(200, 'application/json', JSON.stringify(data()));
        if (req.method === 'POST' && url === `${base}/review`) {
          // Only a page of this server can send JSON here: a browser asks first for any other, and Vite does not agree.
          if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return send(415, 'text/plain', 'send JSON');
          const { text } = JSON.parse(await bodyOf(req)) as { text: string };
          const content = options.content();
          if (content === undefined) return send(409, 'text/plain', 'the content has errors');
          const { refused } = saveReview(root, content, options.title, text);
          return refused.length > 0 ? send(409, 'text/plain', refused.join('; ')) : send(200, 'application/json', JSON.stringify(data()));
        }
        return false;
      };
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').replace(/[?#].*$/, '');
        // Vite asks for the page's own script as `listen/index.html?html-proxy`, which is not for this plugin.
        if (url !== base && !url.startsWith(`${base}/`)) { next(); return; }
        answer(req, res, url).then((done) => { if (!done) next(); }, (err: unknown) => {
          res.statusCode = 500;
          res.end(err instanceof Error ? err.message : String(err));
        });
      });
    },
  };
}
