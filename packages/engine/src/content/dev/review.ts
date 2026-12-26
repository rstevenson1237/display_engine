// The review page's half in Node (docs/design/E26-review-page.md): the approvals files and the approved copies, and the page itself, which the
// content plugin serves at `review/` in development and builds into the site for a game that asks for it.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Plugin as VitePlugin } from 'vite';
import { exportDirOf } from '../../artgen/dev/node.ts';
import { listenItems } from '../../audio/approvals.ts';
import {
  APPROVAL_FILES, applyAnswer, approvalsText, noApprovals, parseAnswers, parseApprovals, type Approval, type Approvals, type ReviewItem,
} from '../../review/approvals.ts';
import { ART_TYPES, filesOf, type ArtItem, type KeptArt } from '../../review/art.ts';
import { type LevelLight } from '../../review/stage.ts';
import { loadData, saveData, type SaveValue } from '../../core/index.ts';
import { Light } from '../../scene/index.ts';
import { LIGHT_FIELDS, lightFor, themeIn } from '../../theme/index.ts';
import { type CompiledContent, type LevelRecord, type PrefabRecord } from '../kinds.ts';
import { readArt, type GameArt, type ImportModule } from './art.ts';
import { type ContentConfig } from './node.ts';

/** The folder of the approved versions of art, beside the game's `content.config.ts`. */
export const APPROVED_DIR = 'approved-art';

/** A game's approvals, or none when it has no files. Throws, naming the file, when one cannot be read. */
export function readApprovals(gameDir: string): Approvals {
  const out = noApprovals();
  for (const [name, types] of Object.entries(APPROVAL_FILES)) {
    const file = path.join(gameDir, name);
    if (!existsSync(file)) continue;
    try {
      Object.assign(out, parseApprovals(readFileSync(file, 'utf8'), types));
    } catch (err) {
      throw new Error(`${name} cannot be read: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return out;
}

/** The files in `approved-art/` that a game's approvals name. */
function approvedFiles(approvals: Approvals): Set<string> {
  return new Set(ART_TYPES.flatMap((type) => Object.values(approvals[type]))
    .flatMap((entry) => (entry.approved === undefined ? [] : filesOf(entry.approved as Approval<KeptArt>))));
}

/** Every asset of a game that a person can approve. */
export const reviewItems = (content: CompiledContent, art: GameArt): ReviewItem[] => [...art.items, ...listenItems(content)];

/** Writes the approved copies that are not there yet, and deletes those that no approval names any more. */
function keepCopies(gameDir: string, approvals: Approvals, art: GameArt): void {
  const dir = path.join(gameDir, APPROVED_DIR);
  const named = approvedFiles(approvals);
  for (const name of named) {
    const file = path.join(dir, name);
    const make = art.files.get(name);
    if (make === undefined || existsSync(file)) continue;
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, make());
  }
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) if (/^[0-9a-f]{16}\.(png|glb|js)$/.test(name) && !named.has(name)) rmSync(path.join(dir, name));
  if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true });
}

/**
 * Applies the lines of a review to a game's approvals files. An answer that cannot hold is left out and reported; the others
 * are written. Returns how many were applied, the files written, and a line for each answer that was refused.
 */
export function saveReview(
  gameDir: string, content: CompiledContent, art: GameArt, title: string, text: string,
): { applied: number; refused: string[]; wrote: string[] } {
  const review = parseAnswers(text);
  if (review.game !== title) throw new Error(`this review is of "${review.game}", not "${title}"`);
  const items = reviewItems(content, art);
  let approvals = readApprovals(gameDir);
  const refused: string[] = [];
  const touched = new Set<string>();
  for (const answer of review.answers) {
    try {
      approvals = applyAnswer(items, approvals, answer);
      touched.add(answer.type);
    } catch (err) {
      refused.push(err instanceof Error ? err.message : String(err));
    }
  }
  const wrote: string[] = [];
  // The copies come first: an approval in the file always has its copy.
  if (ART_TYPES.some((type) => touched.has(type))) keepCopies(gameDir, approvals, art);
  for (const [name, types] of Object.entries(APPROVAL_FILES)) {
    if (!types.some((type) => touched.has(type))) continue;
    writeFileSync(path.join(gameDir, name), approvalsText(approvals, types));
    wrote.push(name);
  }
  return { applied: review.answers.length - refused.length, refused, wrote };
}

/** The light of the first lamp in a level, or undefined. Levels that have only lamps would otherwise show their models in the dark. */
function lampOf(level: LevelRecord, prefabs: Record<string, PrefabRecord>): LevelLight['lamp'] {
  const within = (p: ComponentsAndChildren): Record<string, SaveValue> | undefined => {
    const own = p.components[Light.name] as Record<string, SaveValue> | undefined;
    if (own !== undefined) return own;
    for (const child of p.children ?? []) {
      const found = within(child);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  for (const spawn of level.spawns) {
    const prefab = prefabs[spawn.prefab];
    const light = { ...(prefab === undefined ? undefined : within(prefab)), ...spawn.components[Light.name] as Record<string, SaveValue> | undefined };
    if (Object.keys(light).length === 0) continue;
    const { kind, color, intensity, range, decay } = loadData(Light.schema, light, 'light');
    if (kind !== 'directional') return { color, intensity, range, decay };
  }
  return undefined;
}

type ComponentsAndChildren = Pick<PrefabRecord, 'components'> & { children?: PrefabRecord['children'] };

/** What the page shows. The kinds are the ones it reads. */
export interface ReviewData {
  title: string;
  content: Pick<CompiledContent, 'kinds'>;
  levels: Record<string, LevelLight>;
  art: { items: ArtItem[]; absent: GameArt['absent'] };
  approvals: Approvals;
}

const PAGE_KINDS = ['sound', 'tune', 'sound-style', 'cue', 'music', 'intensity', 'audio-settings', 'brief', 'theme', 'game', 'display'];

export function reviewData(gameDir: string, title: string, content: CompiledContent, art: GameArt): ReviewData {
  const kinds = Object.fromEntries(PAGE_KINDS.flatMap((k) => (content.kinds[k] === undefined ? [] : [[k, content.kinds[k]]])));
  const prefabs = (content.kinds['prefab'] ?? {}) as Record<string, PrefabRecord>;
  const theme = themeIn(content.kinds);
  const levels: Record<string, LevelLight> = {};
  for (const [id, level] of Object.entries((content.kinds['level'] ?? {}) as Record<string, LevelRecord>)) {
    const own = level.blocks['environment'] as Record<string, SaveValue> | undefined;
    if (own === undefined && theme.light === null) continue;
    const environment = saveData(LIGHT_FIELDS, lightFor(theme, own), 'environment');
    const lamp = lampOf(level, prefabs);
    levels[id] = { environment, ...(lamp === undefined ? {} : { lamp }) };
  }
  return { title, content: { kinds }, levels, art: { items: art.items, absent: art.absent }, approvals: readApprovals(gameDir) };
}

/** Imports a game's own module in Node, as the content commands and the site's build do. */
export const importInNode: ImportModule = async (file) => await import(pathToFileURL(file).href) as Record<string, unknown>;

/** Tells the page that art changed: an exported file, or the code that paints pictures. */
const ART_EVENT = 'display-engine:art';

const ENTRY = 'virtual:display-engine-review';
const RESOLVED = `\0${ENTRY}`;

const html = (title: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Review: ${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>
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

/** Where the page was while it covered only sound (E20): links to it lead on. */
const MOVED = '<!doctype html>\n<meta charset="utf-8" />\n<meta http-equiv="refresh" content="0; url=../review/" />\n<a href="../review/">The review page</a>\n';

const TYPES: Record<string, string> = { png: 'image/png', glb: 'model/gltf-binary', js: 'text/javascript' };

export interface ReviewOptions {
  config: ContentConfig;
  /** The content as it was last compiled. */
  content(): CompiledContent | undefined;
}

/** The hooks that serve and build the page. The content plugin adds them to its own. */
export function reviewPlugin(options: ReviewOptions): VitePlugin {
  const { config } = options;
  const { title } = config;
  const inSite = config.review === true || config.listen === true;
  let root = process.cwd();
  let serving = false;
  let importModule = importInNode;
  const page = (): string => path.join(root, 'review/index.html');

  // Painting every picture can take seconds, so the art is read again only when something changed.
  let last: { content: CompiledContent; art: Promise<GameArt> } | undefined;
  const contentNow = (): CompiledContent => {
    const content = options.content();
    if (content === undefined) throw new Error('the content has errors: see the development server');
    return content;
  };
  const artOf = (content: CompiledContent): Promise<GameArt> => {
    if (last?.content !== content) last = { content, art: readArt(root, config, content, importModule) };
    return last.art;
  };
  const data = async (): Promise<ReviewData> => {
    const content = contentNow();
    return reviewData(root, title, content, await artOf(content));
  };

  return {
    name: 'display-engine-review',
    config(user, env) {
      root = path.resolve(user.root ?? process.cwd());
      if (!inSite || env.command !== 'build') return undefined;
      return { build: { rollupOptions: { input: { main: path.join(root, 'index.html'), review: page() } } } };
    },
    configResolved(resolved) {
      root = resolved.root;
      serving = resolved.command === 'serve';
    },
    resolveId(id) {
      if (id === ENTRY) return RESOLVED;
      return inSite && !serving && path.resolve(id) === path.resolve(page()) ? id : undefined;
    },
    async load(id) {
      if (id === RESOLVED) {
        // In development the page asks the server for its data, so that it can ask again when something changes.
        if (serving) return `import { startReview } from 'display-engine/review';
const page = startReview({ server: import.meta.env.BASE_URL + 'review/' });
if (import.meta.hot) {
  import.meta.hot.on('display-engine:content', () => page.reload());
  import.meta.hot.on('${ART_EVENT}', () => page.reload());
  import.meta.hot.on('display-engine:content-error', (lines) => page.say('The content has errors: ' + lines.join('; ')));
}
`;
        const built = await data();
        const art = await artOf(contentNow());
        const files = new Map(art.files);
        for (const name of approvedFiles(built.approvals)) {
          const file = path.join(root, APPROVED_DIR, name);
          if (existsSync(file)) files.set(name, () => readFileSync(file));
        }
        for (const [name, make] of files) this.emitFile({ type: 'asset', fileName: `review/files/${name}`, source: make() });
        this.emitFile({ type: 'asset', fileName: 'listen/index.html', source: MOVED });
        return `import { startReview } from 'display-engine/review';
startReview({ data: ${JSON.stringify(built)}, files: './files/' });
`;
      }
      return !serving && path.resolve(id) === path.resolve(page()) ? html(title) : undefined;
    },
    configureServer(server) {
      const base = `${server.config.base}review`;
      const old = `${server.config.base}listen`;
      importModule = (file) => server.ssrLoadModule(file);
      // An edit of the painter, of anything it imports, or of an exported file.
      const dir = config.art !== undefined ? exportDirOf(root, config.art) : path.resolve(root, config.assets ?? 'public/assets');
      const onChange = (file: string): void => {
        const paints = config.pictures !== undefined && (server.environments.ssr.moduleGraph.getModulesByFile(file.split(path.sep).join('/'))?.size ?? 0) > 0;
        if (!paints && !file.startsWith(dir + path.sep)) return;
        last = undefined;
        server.ws.send({ type: 'custom', event: ART_EVENT });
      };
      server.watcher.add(dir);
      for (const event of ['change', 'add', 'unlink'] as const) server.watcher.on(event, onChange);
      const answer = async (req: IncomingMessage, res: ServerResponse, url: string): Promise<boolean> => {
        const send = (status: number, type: string, body: string | Uint8Array): true => {
          res.statusCode = status;
          res.setHeader('Content-Type', typeof body === 'string' ? `${type}; charset=utf-8` : type);
          res.setHeader('Cache-Control', 'no-store');
          res.end(body);
          return true;
        };
        if (req.method === 'GET' && (url === base || url === old || url === `${old}/`)) {
          res.setHeader('Location', `${base}/`);
          return send(302, 'text/plain', '');
        }
        if (req.method === 'GET' && url === `${base}/`) {
          return send(200, 'text/html', await server.transformIndexHtml(`${base}/index.html`, html(title)));
        }
        if (req.method === 'GET' && url === `${base}/data`) return send(200, 'application/json', JSON.stringify(await data()));
        if (req.method === 'GET' && url.startsWith(`${base}/files/`)) {
          const name = url.slice(`${base}/files/`.length);
          if (!/^[0-9a-f]{16}\.(png|glb|js)$/.test(name)) return send(404, 'text/plain', 'no such file');
          const type = TYPES[path.extname(name).slice(1)]!;
          const copy = path.join(root, APPROVED_DIR, name);
          if (existsSync(copy)) return send(200, type, readFileSync(copy));
          const make = (await artOf(contentNow())).files.get(name);
          return make === undefined ? send(404, 'text/plain', 'no such file') : send(200, type, make());
        }
        if (req.method === 'POST' && url === `${base}/review`) {
          // Only a page of this server can send JSON here: a browser asks first for any other, and Vite does not agree.
          if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return send(415, 'text/plain', 'send JSON');
          const { text } = JSON.parse(await bodyOf(req)) as { text: string };
          const content = options.content();
          if (content === undefined) return send(409, 'text/plain', 'the content has errors');
          const { refused } = saveReview(root, content, await artOf(content), title, text);
          return refused.length > 0 ? send(409, 'text/plain', refused.join('; ')) : send(200, 'application/json', JSON.stringify(await data()));
        }
        return false;
      };
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').replace(/[?#].*$/, '');
        // Vite asks for the page's own script as `review/index.html?html-proxy`, which is not for this plugin.
        if (![base, old].some((b) => url === b || url.startsWith(`${b}/`))) { next(); return; }
        answer(req, res, url).then((done) => { if (!done) next(); }, (err: unknown) => {
          res.statusCode = 500;
          res.end(err instanceof Error ? err.message : String(err));
        });
      });
    },
  };
}
