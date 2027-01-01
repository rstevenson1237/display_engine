// Which of the engine's entry points a game gets (docs/design/E31-kits-as-examples.md section 2).

/**
 * The folders under `packages/engine/src` that hold example modules of contracts. The example games here import them by name.
 * A game takes a copy instead, with `display-engine contract add <name> --example`, so they are not released as entry points.
 */
export const EXAMPLE_FOLDERS = ['kit-fps-player', 'kit-fps-enemy', 'kit-tps', 'kit-rts', 'kit-rts-opponent'] as const;

/** The engine's export map without the example modules: what is released, and what the reference pages describe. */
export function publicExports(exports: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(exports).filter(([key]) => !(EXAMPLE_FOLDERS as readonly string[]).includes(key.split('/')[1]!)));
}
