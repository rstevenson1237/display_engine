// The review page's look. It is a tool page, so it has a style of its own and not the game's theme.

export const STYLE = `
:root { color-scheme: light dark; --page: #f4f4f3; --card: #ffffff; --ink: #191919; --soft: #5f5f5f; --line: #dcdcda; --mark: #257de0;
  --good: #006c10; --warn: #8a5a00; --bad: #b42526; }
@media (prefers-color-scheme: dark) {
  :root { --page: #111111; --card: #191919; --ink: #efefef; --soft: #a3a3a3; --line: #333333; --mark: #338ced; --good: #3fc653; --warn: #fbb315;
    --bad: #f07a7b; }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; background: var(--page); color: var(--ink); font: 15px/1.45 system-ui, sans-serif; }
h1, h2, h3, p { margin: 0; }
h1 { font-size: 1.15rem; } h2 { font-size: 1.4rem; } h3 { font-size: 1rem; }
.soft { color: var(--soft); }
.top { display: flex; flex-wrap: wrap; gap: .3rem 1.2rem; align-items: baseline; padding: .8rem 1.2rem; border-bottom: 1px solid var(--line); }
.say { color: var(--bad); flex-basis: 100%; } .say:empty { display: none; }
.columns { display: grid; grid-template-columns: 16rem minmax(0, 1fr); gap: 1.2rem; padding: 1.2rem; max-width: 76rem; margin: 0 auto; }
@media (max-width: 46rem) { .columns { grid-template-columns: minmax(0, 1fr); } }
nav { display: flex; flex-direction: column; gap: 2px; }
nav h3 { margin: .8rem .6rem .2rem; } nav h3:first-child { margin-top: 0; }
nav button { display: flex; align-items: center; justify-content: space-between; gap: .6rem; text-align: left; border-color: transparent; background: none; }
nav button[aria-current=true] { background: var(--card); border-color: var(--line); font-weight: 600; }
.state { font-weight: 400; font-size: .85em; white-space: nowrap; }
.state.approved { color: var(--good); } .state.changed { color: var(--warn); } .state.new { color: var(--soft); }
button, textarea, select { font: inherit; color: inherit; background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: .4rem .7rem; }
button { cursor: pointer; } button:hover { border-color: var(--mark); } button:disabled { opacity: .5; cursor: default; }
button:focus-visible, textarea:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--mark); outline-offset: 1px; }
button.main, button[aria-pressed=true] { border-color: var(--mark); box-shadow: inset 0 0 0 1px var(--mark); }
textarea { width: 100%; resize: vertical; }
main { display: flex; flex-direction: column; gap: 1rem; }
section { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 1rem; display: flex; flex-direction: column; gap: .7rem; }
.row { display: flex; flex-wrap: wrap; gap: .4rem .5rem; align-items: center; }
.row label { display: inline-flex; gap: .3rem; align-items: center; margin-right: .5rem; }
.picture { position: relative; } .picture canvas { display: block; width: 100%; border-radius: 4px; }
.picture canvas + canvas { margin-top: 2px; }
.now { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--ink); pointer-events: none; }
.tick { position: absolute; left: 4px; transform: translateY(50%); font-size: .72rem; line-height: 1; padding: 1px 3px; border-radius: 3px; background: var(--card);
  color: var(--soft); pointer-events: none; }
.under { display: flex; justify-content: space-between; font-size: .8rem; color: var(--soft); font-variant-numeric: tabular-nums; }
.checks { display: grid; grid-template-columns: auto auto 1fr; gap: .15rem .8rem; margin: 0; padding: 0; font-size: .9rem; }
.pass { color: var(--good); } .flag { color: var(--warn); } .fail { color: var(--bad); } .skip { color: var(--soft); }
.absent { margin: 0 .6rem; font-size: .85em; }
.figures { display: flex; flex-wrap: wrap; gap: 1rem; align-items: flex-end; }
figure { margin: 0; max-width: 100%; } figure canvas { display: block; max-width: 100%; border-radius: 4px; }
figcaption { margin-top: .3rem; font-size: .85em; color: var(--soft); }
.pixels { image-rendering: pixelated; }
.chequered { background: repeating-conic-gradient(#c8c8c8 0% 25%, #ececec 0% 50%) 0 0 / 16px 16px; }
.versions { display: flex; flex-wrap: wrap; gap: 1rem; } .versions section { border: 0; padding: 0; flex: 1 1 18rem; min-width: 0; }
.sheet { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: .8rem; }
.cell { display: flex; flex-direction: column; gap: .4rem; align-items: flex-start; border: 1px solid var(--line); border-radius: 8px; padding: .6rem; min-width: 0; }
.cell canvas { max-width: 100%; }
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: .8rem/1.4 ui-monospace, monospace; }
`;
