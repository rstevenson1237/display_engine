# Benchmark results

The build environment draws in software, so it cannot say how fast the engine runs on a graphics card. The benchmark
page (`examples/bench`, phase E16) can: it draws fixed scenes at each quality and prints the frame times as text.

## How to run it

1. Open <https://rstevenson1237.github.io/display_engine/bench/> (or `npm run dev -w example-bench` and the address Vite
   prints) in a desktop browser. Close other tabs and plug in a laptop.
2. Leave the window at its size: the page draws at 1280 by 720.
3. Press **Run benchmark** and wait about five minutes. Do not switch tabs: browsers slow hidden pages down.
4. Press **Copy results** and paste the text into a new file here named `<date>-<machine>.md`, such as
   `2026-12-11-desktop-rtx3060.md`, under a line naming the machine.

`npm run session -- bench --frames 20` runs the same page in headless Chromium here. Its numbers only prove the page
works.

## What the scenes measure

| Scene | What to read from it |
|---|---|
| `props` against `props-unbatched` | What batching saves: the same 2,000 props in a few draw calls against 2,000 |
| `units` | 200 skinned wardens in two team colours, the far ones as stand-ins: the strategy game's worst case |
| `particles` | About 20,000 shader particles |
| `lamps` at `lamps-0`, `-2`, `-4`, `-8` and `lamps-4-every-2` | What each shadowed lamp costs (a point light draws the scene six more times), and how much redrawing lamp shadows every other frame gives back. This decides `local-shadows` in each quality preset |
| `field` | The sun's shadow over open ground with a thousand batched rocks and trees |

## Reading the numbers

- **frame ms** is the time between animation frames: the browser caps it at the display's refresh, so 16.7 ms at 60 Hz
  is the floor, not a measurement of spare time.
- **gpu p50** is the graphics card's time for a frame, where the browser offers `EXT_disjoint_timer_query_webgl2`
  (most desktop Chrome and Edge builds). It shows the headroom under the refresh floor.
- **cpu p50** is the time the page spends on a frame's ticks and drawing calls.
