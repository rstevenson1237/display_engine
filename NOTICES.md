# Third-party notices

The engine is MIT licensed (see `LICENSE`). A game built on it ships the libraries below. Each one's licence text must
travel with the game. This list grows as phases add libraries; the phase that adds a library adds its entry here.

## Shipped in games

| Library | Version | Licence | Used by | Copyright |
|---|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | 0.187.0 | MIT | Every module that draws, and the maths classes in the core | © 2010-2026 three.js authors |
| [artgen-runtime](https://github.com/rstevenson1237/image_tools) | 1.6.0 | MIT | Loading artgen packs and models (the `artgen` module from E3; the smoke example now) | © rstevenson1237 |
| [artgen-mapgen](https://github.com/rstevenson1237/image_tools) | 0.16.0 | MIT | Dungeon layouts (the `dungeon` generator from E7), with its dependencies artgen-primitives and artgen-workflow 0.17.0 | © rstevenson1237 |
| [artgen-generate](https://github.com/rstevenson1237/image_tools) | 0.17.0 | MIT | Generating artgen recipes at load time (E7's artgen part: `bake="load"` models) | © rstevenson1237 |
| [soundgen](https://github.com/rstevenson1237/image_tools) | 0.1.0 | MIT | Making sounds and tunes (the `audio` module from E19) | © rstevenson1237 |
| [recast-navigation](https://github.com/isaac-mason/recast-navigation-js) | 0.44.0 | MIT, and zlib for the Recast and Detour code it compiles | Navigation meshes (the `nav` module from E10), with @recast-navigation/core, generators and wasm | © 2025 Isaac Mason; Recast and Detour © 2009 Mikko Mononen |

## Planned, not yet installed

These are named in docs/PLAN.md and get a row above when their phase installs them:

| Library | Licence | Phase |
|---|---|---|
| [@bgotink/kdl](https://github.com/bgotink/kdl) | MIT | E2 |
| [@dimforge/rapier3d-compat](https://github.com/dimforge/rapier.js) | Apache-2.0 | E5 |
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

### artgen-runtime, artgen-mapgen, artgen-generate, soundgen

Each of these packages declares the MIT licence in its package file. Their release ships no separate licence text; the MIT text
in this repository's `LICENSE` applies, with the copyright of the image_tools author.

### recast-navigation

```text
The MIT License

Copyright © 2025 Isaac Mason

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

### Recast and Detour (compiled into recast-navigation's WebAssembly)

```text
Copyright (c) 2009 Mikko Mononen memon@inside.org

This software is provided 'as-is', without any express or implied
warranty.  In no event will the authors be held liable for any damages
arising from the use of this software.

Permission is granted to anyone to use this software for any purpose,
including commercial applications, and to alter it and redistribute it
freely, subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not
   claim that you wrote the original software. If you use this software
   in a product, an acknowledgment in the product documentation would be
   appreciated but is not required.
2. Altered source versions must be plainly marked as such, and must not be
   misrepresented as being the original software.
3. This notice may not be removed or altered from any source distribution.
```
