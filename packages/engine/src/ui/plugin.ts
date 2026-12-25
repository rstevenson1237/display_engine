// uiPlugin (docs/design/E8-ui-and-flow.md section 2.2): the 2D layer as a client plugin. It draws screens and the HUD
// in HTML over the canvas, moves focus with the flow's input actions, applies settings, and runs the flow from boot to
// pause. It reads the world and never writes it: buttons call client code, which sends commands.

import { createData, type DataOf } from '../core/index.ts';
import { type ClientPart, type ClientPlugin, type Engine } from '../render/index.ts';
import { PAD_BUTTONS, type InputPlugin, type KeyValueStorage } from '../input/index.ts';
import { ActionKind, AxisKind, Axis2Kind } from '../input/index.ts';
import { type SaveSlots } from '../save/index.ts';
import { el, makeOverlay, type Layer } from './dom.ts';
import { Flow, type FlowState } from './flow.ts';
import { FlowKind, HudKind, ScreenKind, SettingKind, UI_KINDS } from './kinds.ts';
import { Settings, settingsKey, type SettingRecord, type SettingValue } from './settings.ts';
import { controlLabel } from './text.ts';
import { themeVariables } from './theme.ts';
import { themeOf } from '../theme/index.ts';

type Item = DataOf<typeof ScreenKind.schema>['items'][number];
type FlowRecord = DataOf<typeof FlowKind.schema>;

export interface UiOptions {
  /** The input plugin: menus read its actions, the controls screen rebinds through it. */
  input?: InputPlugin;
  /** Where settings are saved. Default `localStorage` under `display-engine:<game title>:settings`. */
  storage?: KeyValueStorage;
  /**
   * Save slots for `do="save"` and `do="load"` buttons (E15 design note 4.3). Saving resumes play with the caption
   * `save-done`; a failure shows `save-failed` or `load-failed` with `{reason}`. A load button for an empty slot is
   * disabled.
   */
  saves?: SaveSlots;
}

/** Values the HUD and `{name}` placeholders read. Client code sets them; they are never game state. */
export class UiValues {
  readonly #values = new Map<string, string | number>();
  set(name: string, value: string | number): void { this.#values.set(name, value); }
  get(name: string): string | number | undefined { return this.#values.get(name); }
  all(): Record<string, string | number> { return Object.fromEntries(this.#values); }
}

export interface UiPlugin extends ClientPlugin {
  readonly state: FlowState;
  /** The screens shown, bottom first. */
  readonly screens: readonly string[];
  readonly values: UiValues;
  readonly settings: Settings;
  /** The language texts are shown in. */
  readonly language: string;
  /** The overlay element, with one child per layer. */
  readonly root: HTMLElement;
  /** A text in the current language, with `{name}` filled from `values` and then `extra`. */
  text(id: string, extra?: Record<string, string | number>): string;
  /** The captions showing now, in the current language, oldest first (E9 design note 2.3). */
  readonly captions: readonly string[];
  /**
   * Shows a caption: text `id` for `seconds`, unless a setting with the `captions` effect is off. The audio plugin calls
   * it for cues that name a caption; game code may too.
   */
  caption(id: string, seconds: number, extra?: Record<string, string | number>): void;
  /** Hears the flow's interface sounds: a cue id when focus moves, an item is accepted or a screen closes. */
  onSound(listener: (cue: string) => void): () => void;
  /** Hears a button with `do="event"`. Returns a function that stops listening. */
  on(event: string, listener: () => void): () => void;
  /** The loading screen, the start level, then the main menu. `play` names the level that Play then starts. */
  boot(options?: { play?: string | undefined }): Promise<void>;
  /** Loads a level if it is not the one loaded (default: the flow's `play`, or the start level), then plays. */
  play(level?: string): Promise<void>;
  /** Loads the current level afresh, through loading, then plays: an end screen's "again". */
  restart(): Promise<void>;
  pause(): void;
  resume(): void;
  menu(): void;
  open(screen: string): void;
  back(): void;
}

const need = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('ui: the engine has not started yet; use the ui once createEngine returns');
  return value;
};

export function uiPlugin(options: UiOptions = {}): UiPlugin {
  const input = options.input;
  const values = new UiValues();
  const listeners = new Map<string, (() => void)[]>();
  let soundListeners: ((cue: string) => void)[] = [];
  const sound = (cue: string): void => { if (cue !== '') for (const l of soundListeners) l(cue); };
  /** Captions showing: the text id, its values and the seconds left. */
  let captionList: { id: string; extra: Record<string, string | number>; left: number }[] = [];
  let captionsOn = true;
  let renderCaptions: () => void = () => {};
  let engine: Engine | undefined;
  let settings: Settings | undefined;
  let flow: Flow | undefined;
  let root: HTMLElement | undefined;
  /** The level that Play starts when its button names none: `boot`'s `play`, else the flow's or the game's. */
  let playLevel: string | undefined;
  let language = '';
  let sync: () => void = () => {};
  /** Which item had focus on each screen, so going back returns to it. A screen opened afresh starts at the top. */
  const focusMemory = new Map<string, string>();

  const text = (id: string, extra: Record<string, string | number> = {}): string =>
    id === '' ? '' : need(engine).content.text(id, { ...values.all(), ...extra }, language);

  const client = (e: Engine): ClientPart => {
    engine = e;
    const content = e.content;
    const doc = e.canvas.ownerDocument;
    const warn = (m: string): void => e.assets.warnOnce(`ui:${m}`, m);
    const records: Record<string, SettingRecord> = Object.fromEntries(
      content.ids(SettingKind).map((id) => [id, content.get(SettingKind, id)]));
    const storage = options.storage ?? (globalThis.localStorage as KeyValueStorage | undefined);
    settings = new Settings(records, storage, settingsKey(content.game.title), warn);
    const flowRecord: FlowRecord = content.has(FlowKind, 'default') ? content.get(FlowKind, 'default')
      : createData(FlowKind.schema);
    flow = new Flow({ menu: flowRecord.menu, pause: flowRecord.pause, loading: flowRecord.loading });
    const overlay = makeOverlay(e.canvas);
    root = overlay.root;
    const layers = overlay.layers;
    language = content.game.language;
    let scale = 1;
    let contextPushed = false;
    let ignoreFrame = false;
    let waiting: { name: string; slot: number } | undefined;
    let hudCells: { el: HTMLElement; item: Item; last: string }[] = [];
    /** What each focusable element does when accepted, and the setting it steps. */
    const activate = new WeakMap<Element, () => void>();
    const stepping = new WeakMap<Element, string>();

    /** The content's `reloads` when the theme was last applied, so that saving the record in development shows at once. */
    let themed = -1;
    const applyTheme = (): void => {
      themed = content.reloads;
      for (const [k, v] of Object.entries(themeVariables(themeOf(content), scale))) overlay.root.style.setProperty(k, v);
    };

    // -- Settings and their effects ---------------------------------------------------------------------------

    const applySetting = (id: string, value: SettingValue): void => {
      const r = records[id]!;
      const n = typeof value === 'number' ? value : 0;
      switch (r.effect) {
        case 'quality':
          if (typeof value === 'string' && value !== e.quality) e.setQuality(value);
          break;
        case 'language':
          if (typeof value === 'string') { language = value; renderAll(); }
          break;
        case 'interface-scale':
          scale = n > 0 ? n : 1;
          applyTheme();
          break;
        case 'reduced-motion':
          e.cameras.shakeScale = n > 0 ? 0 : 1;
          overlay.root.classList.toggle('de-reduced-motion', n > 0);
          break;
        case 'hold-toggle':
          for (const a of r.actions) input?.setToggle(a, n > 0);
          break;
        case 'captions':
          captionsOn = n > 0;
          if (!captionsOn) captionList = [];
          renderCaptions();
          break;
        default:
          break;
      }
    };

    // -- Screens --------------------------------------------------------------------------------------------------

    const focusables = (): HTMLElement[] => {
      const top = flow!.top;
      if (top === undefined) return [];
      const layer = layerOf(top);
      return [...layers[layer].querySelectorAll<HTMLElement>('[data-focus]')];
    };

    const layerOf = (screen: string): Layer =>
      content.has(ScreenKind, screen) && content.get(ScreenKind, screen).layer === 'dialog' ? 'dialog' : 'menu';

    const settingValueText = (id: string): string => {
      const r = records[id]!;
      const v = settings!.get(id);
      if (r.type === 'toggle') return v === 1 ? '■' : '□';
      if (r.type === 'range') return r.max <= 1 && r.min >= 0 ? `${Math.round(Number(v) * 100)}%` : `${v}`;
      const option = r.options.find((o) => o.id === v);
      return option === undefined ? String(v) : text(option.text);
    };

    const bindingSlots = (name: string): number => {
      if (content.has(Axis2Kind, name)) return 4;
      if (content.has(AxisKind, name)) return 2;
      return Math.max(1, input?.bindings(name).keys.length ?? 1);
    };

    const startCapture = (name: string, slot: number): void => {
      if (input === undefined || waiting !== undefined) return;
      waiting = { name, slot };
      renderScreens();
      void input.capture().then((control) => {
        const backKeys = flowRecord.back === '' ? [] : input.bindings(flowRecord.back).keys;
        waiting = undefined;
        ignoreFrame = true;
        if (!backKeys.includes(control)) {
          const pad = (PAD_BUTTONS as readonly string[]).includes(control);
          try {
            if (pad && content.has(ActionKind, name)) input.rebind(name, 'pad', 0, control);
            else if (!pad) input.rebind(name, 'keys', slot, control);
          } catch (err) {
            warn(`ui: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        renderScreens();
      });
    };

    const doItem = (item: Item): void => {
      switch (item.do) {
        case 'open': api.open(item.target); break;
        case 'back': api.back(); break;
        case 'resume': api.resume(); break;
        case 'play': void api.play(item.target === '' ? undefined : item.target); break;
        case 'restart': void api.restart(); break;
        case 'menu': api.menu(); break;
        case 'reset-bindings': input?.resetBindings(); renderScreens(); break;
        case 'reset-settings': settings!.reset(); break;
        case 'event': for (const l of listeners.get(item.target) ?? []) l(); break;
        case 'save': saveTo(item.target || 'quick'); break;
        case 'load': void loadFrom(item.target || 'quick'); break;
        default: break;
      }
    };

    const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));
    const saveTo = (slot: string): void => {
      const saves = options.saves;
      if (saves === undefined) { warn('ui: a save button needs uiPlugin({ saves })'); return; }
      try {
        saves.saveGame(slot);
        api.resume();
        api.caption('save-done', 2);
      } catch (err) {
        api.caption('save-failed', 4, { reason: reason(err) });
      }
    };
    const loadFrom = async (slot: string): Promise<void> => {
      const saves = options.saves;
      if (saves === undefined) { warn('ui: a load button needs uiPlugin({ saves })'); return; }
      try {
        await saves.loadGame(slot);
        go((f) => f.play());
      } catch (err) {
        api.caption('load-failed', 4, { reason: reason(err) });
      }
    };

    /** Makes an element focusable and acceptable. Clicks the browser makes from keys (detail 0) are left to accept. */
    const focusable = (node: HTMLElement, key: string, run: () => void): void => {
      node.dataset['focus'] = key;
      node.tabIndex = 0;
      activate.set(node, run);
      node.addEventListener('click', (ev) => { if ((ev as MouseEvent).detail > 0) run(); });
    };

    const renderItem = (panel: HTMLElement, item: Item, index: number): void => {
      const key = `${index}`;
      switch (item.type) {
        case 'heading': panel.appendChild(el(doc, 'h2', '', text(item.text))); break;
        case 'label': panel.appendChild(el(doc, 'p', '', text(item.text))); break;
        case 'bar': panel.appendChild(bar(item)); break;
        case 'button': {
          const b = el(doc, 'button', '', text(item.text)) as HTMLButtonElement;
          const empty = item.do === 'load' && options.saves !== undefined && !options.saves.has(item.target || 'quick');
          if (empty) b.disabled = true;
          focusable(b, key, () => { if (!empty) doItem(item); });
          panel.appendChild(b);
          break;
        }
        case 'setting': {
          if (records[item.target] === undefined) break;
          const r = records[item.target]!;
          const row = el(doc, 'div', 'de-row');
          row.appendChild(el(doc, 'span', '', text(item.text || r.text)));
          const control = el(doc, 'button', '', settingValueText(item.target));
          if (r.type !== 'choice') control.dataset['raw'] = '';
          control.setAttribute('role', r.type === 'toggle' ? 'switch' : r.type === 'range' ? 'slider' : 'button');
          if (r.type === 'toggle') control.setAttribute('aria-checked', String(settings!.get(item.target) === 1));
          if (r.type === 'range') control.setAttribute('aria-valuenow', String(settings!.get(item.target)));
          control.dataset['setting'] = item.target;
          focusable(control, key, () => settings!.step(item.target, 1));
          stepping.set(control, item.target);
          row.appendChild(control);
          panel.appendChild(row);
          break;
        }
        case 'binding': {
          const row = el(doc, 'div', 'de-row');
          row.appendChild(el(doc, 'span', '', text(item.text)));
          const keys = el(doc, 'div', 'de-keys');
          const bound = input?.bindings(item.target).keys ?? [];
          for (let slot = 0; slot < bindingSlots(item.target); slot++) {
            const isWaiting = waiting?.name === item.target && waiting.slot === slot;
            const label = isWaiting ? (flowRecord.waiting === '' ? '…' : text(flowRecord.waiting))
              : controlLabel(bound[slot] ?? '');
            const b = el(doc, 'button', '', label);
            if (!isWaiting || flowRecord.waiting === '') b.dataset['raw'] = '';
            b.dataset['binding'] = `${item.target}:${slot}`;
            focusable(b, `${key}:${slot}`, () => startCapture(item.target, slot));
            keys.appendChild(b);
          }
          row.appendChild(keys);
          panel.appendChild(row);
          break;
        }
      }
    };

    const bar = (item: Item): HTMLElement => {
      const outer = el(doc, 'div', 'de-bar');
      outer.setAttribute('role', 'progressbar');
      outer.dataset['value'] = item.value;
      outer.appendChild(el(doc, 'div'));
      setBar(outer, Number(values.get(item.value) ?? 0));
      return outer;
    };
    const setBar = (outer: HTMLElement, v: number): void => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
      (outer.firstChild as HTMLElement).style.width = `${clamped * 100}%`;
      outer.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
    };

    let shown: string | undefined;
    const renderScreens = (): void => {
      const active = doc.activeElement as HTMLElement | null;
      if (shown !== undefined && active !== null && overlay.root.contains(active) && active.dataset['focus'] !== undefined) {
        focusMemory.set(shown, active.dataset['focus']);
      }
      shown = flow!.top;
      const focused = shown === undefined ? undefined : focusMemory.get(shown);
      for (const layer of ['menu', 'dialog'] as const) {
        layers[layer].replaceChildren();
        layers[layer].classList.remove('de-open');
      }
      const top = flow!.top;
      if (top === undefined || !content.has(ScreenKind, top)) {
        if (top !== undefined) warn(`ui: no screen "${top}" in the content`);
        return;
      }
      const screen = content.get(ScreenKind, top);
      const layer = layers[layerOf(top)];
      layer.classList.add('de-open');
      const panel = el(doc, 'div', 'de-panel');
      panel.dataset['screen'] = top;
      if (screen.title !== '') panel.appendChild(el(doc, 'h1', '', text(screen.title)));
      screen.items.forEach((item, i) => renderItem(panel, item, i));
      layer.appendChild(panel);
      const list = focusables();
      const again = focused === undefined ? undefined : list.find((n) => n.dataset['focus'] === focused);
      (again ?? list[0])?.focus({ preventScroll: true });
    };

    // Only the record's own cells are replaced: kits add their own parts to the HUD layer (a command card, a
    // minimap), and those must survive the HUD being drawn again when play starts.
    const renderHud = (): void => {
      for (const cell of hudCells) cell.el.remove();
      hudCells = [];
      if (!flow!.hud || flowRecord.hud === '' || !content.has(HudKind, flowRecord.hud)) return;
      const before = layers.hud.firstChild;
      for (const item of content.get(HudKind, flowRecord.hud).items) {
        const cell = el(doc, 'div', `de-hud-item de-${item.anchor}`);
        if (item.type === 'bar') cell.appendChild(bar(item));
        layers.hud.insertBefore(cell, before);
        hudCells.push({ el: cell, item, last: '' });
      }
      updateHud();
    };

    const updateHud = (): void => {
      for (const cell of hudCells) {
        if (cell.item.type === 'bar') {
          setBar(cell.el.firstChild as HTMLElement, Number(values.get(cell.item.value) ?? 0));
          continue;
        }
        const now = text(cell.item.text);
        if (now !== cell.last) { cell.el.textContent = now; cell.last = now; }
      }
    };

    const updateBars = (): void => {
      for (const outer of overlay.root.querySelectorAll<HTMLElement>('.de-layer-menu .de-bar, .de-layer-dialog .de-bar')) {
        setBar(outer, Number(values.get(outer.dataset['value'] ?? '') ?? 0));
      }
    };

    renderCaptions = (): void => {
      layers.captions.replaceChildren(...captionList.map((c) => el(doc, 'div', 'de-caption', text(c.id, c.extra))));
    };

    const renderAll = (): void => {
      overlay.root.lang = language;
      renderScreens();
      renderHud();
      renderCaptions();
    };

    /** Makes the host, the input stack and the page match the flow. */
    sync = (): void => {
      e.paused = flow!.paused;
      const wantContext = flow!.top !== undefined && flowRecord.context !== '';
      if (input !== undefined && wantContext !== contextPushed) {
        if (wantContext) input.push(flowRecord.context);
        else input.pop(flowRecord.context);
        contextPushed = wantContext;
      }
      renderAll();
    };

    // -- Start-up -------------------------------------------------------------------------------------------------

    applyTheme();
    for (const id of settings.ids) applySetting(id, settings.get(id));
    const stopSettings = settings.onChange((id, value) => {
      applySetting(id, value);
      renderScreens();
    });
    const visibility = (): void => {
      if (doc.visibilityState === 'hidden' && flow!.state === 'play' && flowRecord.pause !== '') api.pause();
    };
    doc.addEventListener('visibilitychange', visibility);
    renderAll();

    const moveFocus = (by: number): void => {
      const list = focusables();
      if (list.length === 0) return;
      const at = list.indexOf(doc.activeElement as HTMLElement);
      const next = at < 0 ? (by > 0 ? 0 : list.length - 1) : (at + by + list.length) % list.length;
      list[next]!.focus({ preventScroll: true });
    };
    const pressed = (action: string): boolean => action !== '' && input !== undefined && input.justPressed(action);

    return {
      frameStart() {
        if (input === undefined || flow!.state === 'boot' || flow!.state === 'loading') return;
        if (ignoreFrame || waiting !== undefined) { ignoreFrame = false; return; }
        if (flow!.top === undefined) {
          if (pressed(flowRecord.pauseAction) && flowRecord.pause !== '') api.pause();
          return;
        }
        const focused = doc.activeElement;
        if (pressed(flowRecord.back)) { sound(flowRecord.soundBack); api.back(); return; }
        if (pressed(flowRecord.up)) { moveFocus(-1); sound(flowRecord.soundMove); }
        if (pressed(flowRecord.down)) { moveFocus(1); sound(flowRecord.soundMove); }
        const setting = focused === null ? undefined : stepping.get(focused);
        if (setting !== undefined && pressed(flowRecord.left)) { settings!.step(setting, -1); sound(flowRecord.soundMove); }
        if (setting !== undefined && pressed(flowRecord.right)) { settings!.step(setting, 1); sound(flowRecord.soundMove); }
        if (pressed(flowRecord.accept) && focused !== null && activate.has(focused)) {
          sound(flowRecord.soundAccept);
          activate.get(focused)!();
        }
      },
      frameEnd(dt) {
        if (themed !== content.reloads) applyTheme();
        if (captionList.length > 0) {
          const before = captionList.length;
          for (const c of captionList) c.left -= dt;
          captionList = captionList.filter((c) => c.left > 0);
          if (captionList.length !== before) renderCaptions();
        }
        if (hudCells.length > 0) updateHud();
        if (flow!.state === 'loading') updateBars();
      },
      dispose() {
        stopSettings();
        captionList = [];
        soundListeners = [];
        doc.removeEventListener('visibilitychange', visibility);
        overlay.remove();
        engine = undefined;
      },
    };
  };

  const go = (change: (f: Flow) => void): void => {
    change(need(flow));
    sync();
  };

  const load = async (level: string | undefined): Promise<void> => {
    const e = need(engine);
    go((f) => f.loading());
    values.set('progress', 0);
    await e.loadLevel(level, (done, total) => { values.set('progress', total > 0 ? done / total : 1); });
    values.set('progress', 1);
  };

  const api: UiPlugin = {
    name: 'ui',
    kinds: UI_KINDS,
    client,
    values,
    get state() { return need(flow).state; },
    get screens() { return need(flow).stack; },
    get settings() { return need(settings); },
    get language() { return language; },
    get root() { return need(root); },
    text,
    get captions() { return captionList.map((c) => text(c.id, c.extra)); },
    caption(id, seconds, extra = {}) {
      if (!captionsOn || id === '' || !(seconds > 0)) return;
      // The same caption again restarts its time instead of showing twice.
      const same = captionList.find((c) => c.id === id);
      if (same !== undefined) { same.left = Math.max(same.left, seconds); same.extra = extra; return; }
      captionList.push({ id, extra, left: seconds });
      renderCaptions();
    },
    onSound(listener) {
      soundListeners.push(listener);
      return () => { soundListeners = soundListeners.filter((l) => l !== listener); };
    },
    on(event, listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return () => { listeners.set(event, (listeners.get(event) ?? []).filter((l) => l !== listener)); };
    },
    async boot(options) {
      playLevel = options?.play;
      await load(undefined);
      go((f) => f.menu());
    },
    async play(level) {
      const e = need(engine);
      const flowRecord = e.content.has(FlowKind, 'default') ? e.content.get(FlowKind, 'default') : undefined;
      const target = level ?? playLevel ?? (flowRecord?.play || e.content.game.startLevel || undefined);
      if (target !== undefined && target !== e.level) await load(target);
      go((f) => f.play());
    },
    async restart() {
      const e = need(engine);
      await load(e.level);
      go((f) => f.play());
    },
    pause() {
      if (need(flow).state === 'play') focusMemory.clear();
      go((f) => f.pause());
    },
    resume() { go((f) => f.resume()); },
    menu() {
      focusMemory.clear();
      go((f) => f.menu());
    },
    open(screen) {
      focusMemory.delete(screen);
      go((f) => f.open(screen));
    },
    back() { go((f) => f.back()); },
  };
  return api;
}
