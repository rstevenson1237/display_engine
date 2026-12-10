// The overlay's elements and style sheet (docs/design/E8-ui-and-flow.md sections 2.4 and 2.5). Colours, font and size
// come from the theme through CSS variables; nothing here names a colour of its own.

export const LAYERS = ['world', 'hud', 'captions', 'menu', 'dialog', 'debug'] as const;
export type Layer = (typeof LAYERS)[number];

const CSS = `
.de-ui { position: absolute; inset: 0; pointer-events: none; overflow: hidden; color: var(--ui-text);
  font-family: var(--ui-font); font-size: var(--ui-size); line-height: 1.35; }
.de-ui > div { position: absolute; inset: 0; pointer-events: none; }
.de-ui .de-layer-menu.de-open, .de-ui .de-layer-dialog.de-open { pointer-events: auto;
  background: color-mix(in srgb, var(--ui-background) 55%, transparent);
  display: flex; align-items: center; justify-content: center; }
.de-ui .de-panel { background: var(--ui-panel); border-radius: var(--ui-radius); padding: 1.1em 1.4em;
  min-width: 18em; max-width: 80%; max-height: 90%; overflow: auto; box-shadow: 0 0.4em 1.6em rgb(0 0 0 / 0.5); }
.de-ui h1 { font-size: 1.4em; margin: 0 0 0.6em; }
.de-ui h2 { font-size: 1em; margin: 0.9em 0 0.3em; color: var(--ui-muted); text-transform: uppercase;
  letter-spacing: 0.06em; }
.de-ui p { margin: 0.3em 0; }
.de-ui button, .de-ui [role="slider"] { font: inherit; color: var(--ui-text); background: var(--ui-background);
  border: 2px solid transparent; border-radius: var(--ui-radius); padding: 0.35em 0.8em; cursor: pointer;
  outline: none; }
.de-ui .de-panel > button { display: block; width: 100%; margin: 0.35em 0; text-align: left; }
.de-ui button:focus-visible, .de-ui button:focus, .de-ui [role="slider"]:focus { border-color: var(--ui-focus); }
.de-ui button.de-accent, .de-ui button:focus.de-accent { background: var(--ui-accent); color: var(--ui-accent-text); }
.de-ui .de-row { display: flex; align-items: center; justify-content: space-between; gap: 1em; margin: 0.3em 0; }
.de-ui .de-row > span { color: var(--ui-text); }
.de-ui .de-keys { display: flex; gap: 0.3em; }
.de-ui .de-keys button { min-width: 2.6em; text-align: center; padding: 0.25em 0.5em; }
.de-ui .de-bar { height: 0.6em; min-width: 10em; background: var(--ui-background); border-radius: var(--ui-radius);
  overflow: hidden; }
.de-ui .de-bar > div { height: 100%; background: var(--ui-accent); }
.de-ui .de-hud-item { position: absolute; pointer-events: auto; background: var(--ui-panel);
  border-radius: var(--ui-radius); padding: 0.25em 0.6em; margin: 0.6em; }
.de-ui .de-top-left { top: 0; left: 0; } .de-ui .de-top-right { top: 0; right: 0; }
.de-ui .de-bottom-left { bottom: 0; left: 0; } .de-ui .de-bottom-right { bottom: 0; right: 0; }
.de-ui .de-top { top: 0; left: 50%; transform: translateX(-50%); }
.de-ui .de-bottom { bottom: 0; left: 50%; transform: translateX(-50%); }
.de-ui .de-hud-item.de-center { top: 50%; left: 50%; transform: translate(-50%, -50%); margin: 0; background: none;
  pointer-events: none; }
.de-ui .de-world-label { position: absolute; left: 0; top: 0; transform: translate(-50%, -100%); white-space: nowrap;
  font-size: 0.8em; text-align: center; background: var(--ui-panel); border-radius: var(--ui-radius);
  padding: 0.1em 0.5em 0.25em; }
.de-ui .de-world-label .de-bar { min-width: 5em; height: 0.4em; margin-top: 0.15em; }
.de-ui .de-lock-marker { position: absolute; left: 0; top: 0; width: 1.1em; height: 1.1em; margin: -0.55em 0 0 -0.55em;
  border: 0.18em solid var(--ui-accent); border-radius: 50%; pointer-events: none; }
.de-ui .de-hud-flash { position: absolute; inset: 0; background: var(--ui-accent); opacity: 0; pointer-events: none; }
.de-ui .de-layer-captions { display: flex; flex-direction: column; align-items: center; justify-content: flex-end;
  padding-bottom: 3.2em; gap: 0.3em; }
.de-ui .de-caption { background: var(--ui-panel); border-radius: var(--ui-radius); padding: 0.2em 0.7em;
  max-width: 70%; text-align: center; }
.de-ui:not(.de-reduced-motion) .de-panel { transition: opacity 120ms; }
`;

/** Makes the overlay over the canvas, with one element per layer. */
export function makeOverlay(canvas: HTMLCanvasElement): { root: HTMLElement; layers: Record<Layer, HTMLElement>;
  remove(): void; } {
  const doc = canvas.ownerDocument;
  const parent = canvas.parentElement ?? doc.body;
  if (doc.defaultView?.getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  const style = doc.createElement('style');
  style.textContent = CSS;
  doc.head.appendChild(style);
  const root = doc.createElement('div');
  root.className = 'de-ui';
  const layers = {} as Record<Layer, HTMLElement>;
  for (const name of LAYERS) {
    const el = doc.createElement('div');
    el.className = `de-layer-${name}`;
    root.appendChild(el);
    layers[name] = el;
  }
  parent.appendChild(root);
  return { root, layers, remove() { root.remove(); style.remove(); } };
}

/** An element with a class and text. */
export function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text = ''):
HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (className !== '') e.className = className;
  if (text !== '') e.textContent = text;
  return e;
}
