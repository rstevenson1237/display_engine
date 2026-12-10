// Reads the session tool's command line. Kept apart from cli.ts so it can be tested without starting anything.

import { parseArgs } from 'node:util';

export type Command =
  | { name: 'help' }
  | { name: 'examples' }
  | { name: 'screenshot'; example: string; out: string; width: number; height: number; build: boolean }
  | { name: 'checks'; skipAccept: boolean }
  | { name: 'content'; build: boolean }
  | { name: 'replay'; bundle: string; example: string | undefined }
  | { name: 'bench'; frames: number | undefined; build: boolean };

export const USAGE = `Usage: npm run session -- <command> [options]

Commands:
  examples                     List the example games.
  screenshot <example>         Build and serve an example, wait for its test hook, save a picture of the page and
                               print what the hook reports as JSON.
      --out <file>             Where to save the picture (default .session/<example>.png).
      --width <px>             Page width (default 960).
      --height <px>            Page height (default 600).
      --no-build               Serve the last build instead of building again.
  content                      Check every game's KDL content and print each error as file:line:column CODE message.
      --build                  Also write the generated files and content references.
  replay <bundle.json>         Play a replay bundle (made with the debug panel, ?debug=1) in the game's headless sim
                               and print one JSON line: ticks, hash, expected hash, whether it matched. Exit code 1
                               when it did not.
      --example <name>         The example to play it in (default: the game the bundle names).
  bench                        Run the benchmark page (E16) in headless Chromium and print its results. Software
                               drawing makes the numbers meaningless: run the published page on real hardware.
      --frames <n>             Frames timed per scene and quality (default: the page's, 240).
      --no-build               Serve the last build instead of building again.
  checks                       Run every check a phase must pass, in order, and print one line per check.
      --skip-accept            Leave out the browser checks.
  help                         Show this text.
`;

export class UsageError extends Error {}

export function parseCommand(argv: string[]): Command {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: 'string' },
        width: { type: 'string' },
        height: { type: 'string' },
        'no-build': { type: 'boolean', default: false },
        'skip-accept': { type: 'boolean', default: false },
        build: { type: 'boolean', default: false },
        example: { type: 'string' },
        frames: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (err) {
    // parseArgs throws for unknown options and missing values. Its message names the option.
    throw new UsageError(err instanceof Error ? err.message : String(err));
  }
  const { values, positionals } = parsed;
  const [name, ...rest] = positionals;
  if (values.help || name === undefined || name === 'help') return { name: 'help' };
  switch (name) {
    case 'examples':
      expectArgs(name, rest, 0);
      return { name };
    case 'screenshot': {
      expectArgs(name, rest, 1);
      const example = rest[0]!;
      return {
        name,
        example,
        out: values.out ?? `.session/${example}.png`,
        width: positiveInt('--width', values.width, 960),
        height: positiveInt('--height', values.height, 600),
        build: !values['no-build'],
      };
    }
    case 'checks':
      expectArgs(name, rest, 0);
      return { name, skipAccept: values['skip-accept'] };
    case 'content':
      expectArgs(name, rest, 0);
      return { name, build: values.build };
    case 'replay':
      expectArgs(name, rest, 1);
      return { name, bundle: rest[0]!, example: values.example };
    case 'bench':
      expectArgs(name, rest, 0);
      return {
        name, build: !values['no-build'],
        frames: values.frames === undefined ? undefined : positiveInt('--frames', values.frames, 240),
      };
    default:
      throw new UsageError(`Unknown command "${name}". Run "npm run session -- help" for the list.`);
  }
}

function expectArgs(command: string, args: string[], count: number): void {
  if (args.length !== count) {
    throw new UsageError(`"${command}" takes ${count === 0 ? 'no arguments' : `${count} argument`}, got ${args.length}.`);
  }
}

function positiveInt(flag: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new UsageError(`${flag} must be a whole number above 0, got "${raw}".`);
  return n;
}
