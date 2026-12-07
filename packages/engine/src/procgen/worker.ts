// The engine's default generation worker: it serves the engine's own generators (E7 design note 3.4).

import { ENGINE_GENERATORS } from './gen/index.ts';
import { serveGenerators } from './serve.ts';

serveGenerators(ENGINE_GENERATORS);
