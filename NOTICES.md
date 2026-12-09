# Third-party notices

The engine is MIT licensed (see `LICENSE`). A game built on it ships the libraries below. Each one's licence text must
travel with the game. This list grows as phases add libraries; the phase that adds a library adds its entry here.

## Shipped in games

| Library | Version | Licence | Used by | Copyright |
|---|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | 0.187.0 | MIT | Every module that draws, and the maths classes in the core | © 2010-2026 three.js authors |
| [artgen-runtime](https://github.com/rstevenson1237/image_tools) | 1.6.0 | MIT | Loading artgen packs and models (the `artgen` module from E3; the smoke example now) | © rstevenson1237 |
| [artgen-mapgen](https://github.com/rstevenson1237/image_tools) | 0.14.1 | MIT | Dungeon layouts (the `dungeon` generator from E7), with its dependencies artgen-primitives and artgen-workflow 0.15.0 | © rstevenson1237 |
| [artgen-generate](https://github.com/rstevenson1237/image_tools) | 0.15.0 | MIT | Generating artgen recipes at load time (E7's artgen part; installed, not yet called by the engine) | © rstevenson1237 |

## Planned, not yet installed

These are named in docs/PLAN.md and get a row above when their phase installs them:

| Library | Licence | Phase |
|---|---|---|
| [@bgotink/kdl](https://github.com/bgotink/kdl) | MIT | E2 |
| [@dimforge/rapier3d-compat](https://github.com/dimforge/rapier.js) | Apache-2.0 | E5 |
| [recast-navigation](https://github.com/isaac-mason/recast-navigation-js) | MIT (Recast itself: zlib) | E10 |
| Fonts for the 2D layer | To be chosen in E8 | E8 |

## Development only, not shipped

TypeScript (Apache-2.0), Vite (MIT), Vitest (MIT) and Playwright (Apache-2.0) build and test the engine. They are not
part of a built game.

## Licence texts

### three.js

```text
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### artgen-runtime, artgen-mapgen, artgen-generate

Each artgen package declares the MIT licence in its package file. Their release ships no separate licence text; the MIT text
in this repository's `LICENSE` applies, with the copyright of the image_tools author.
