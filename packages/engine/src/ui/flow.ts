// The game-state flow (docs/design/E8-ui-and-flow.md section 4): boot, loading, menu, play and pause, and the stack of
// screens shown over them. Pure state; the plugin turns it into a page, a paused host and an input context.

export type FlowState = 'boot' | 'loading' | 'menu' | 'play' | 'pause';

export interface FlowScreens {
  menu: string;
  pause: string;
  loading: string;
}

export class Flow {
  readonly #screens: FlowScreens;
  #state: FlowState = 'boot';
  #stack: string[] = [];

  constructor(screens: FlowScreens) {
    this.#screens = screens;
  }

  get state(): FlowState {
    return this.#state;
  }

  /** The screens shown, bottom first. */
  get stack(): readonly string[] {
    return this.#stack;
  }

  /** The screen on top, which has focus, or undefined when none shows. */
  get top(): string | undefined {
    return this.#stack[this.#stack.length - 1];
  }

  /** The host runs ticks only in play. */
  get paused(): boolean {
    return this.#state !== 'play';
  }

  get hud(): boolean {
    return this.#state === 'play';
  }

  loading(): void {
    this.#set('loading', this.#screens.loading);
  }

  menu(): void {
    this.#set('menu', this.#screens.menu);
  }

  play(): void {
    this.#set('play', '');
  }

  /** From play, to the pause menu. Elsewhere it does nothing. */
  pause(): void {
    if (this.#state === 'play') this.#set('pause', this.#screens.pause);
  }

  /** From pause, back to play. Elsewhere it does nothing. */
  resume(): void {
    if (this.#state === 'pause') this.play();
  }

  /** Puts a screen on top. In play it pauses first; while loading it does nothing. */
  open(screen: string): void {
    if (this.#state === 'loading' || this.#state === 'boot') return;
    if (this.#state === 'play') this.pause();
    this.#stack = [...this.#stack, screen];
  }

  /** Closes the top screen. The pause menu's own back resumes; the main menu and loading screen stay. */
  back(): void {
    if (this.#stack.length > 1) { this.#stack = this.#stack.slice(0, -1); return; }
    if (this.#state === 'pause') this.resume();
  }

  #set(state: FlowState, screen: string): void {
    this.#state = state;
    this.#stack = screen === '' ? [] : [screen];
  }
}
