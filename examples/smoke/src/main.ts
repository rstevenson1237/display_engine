// The smoke scene from docs/PLAN.md section 3: the artgen ghoul sprite and the rigged warden model drawn together by
// three.js. Phase E0's browser check draws it and compares it to a stored picture, so the scene is fixed: no clock,
// no animation loop, no flicker. Each animation is advanced by a fixed number of milliseconds, then one frame is drawn.
//
// This example uses three.js and the artgen runtime directly, because the engine's render and artgen modules arrive in
// phase E3. It still sets the test hook that the Playwright harness reads (tools/harness/hook.ts).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadPack } from 'display-engine/sprites';
import { billboardAngle, riggedModel, threeAdapter, threeLitAdapter, tileTexture } from 'display-engine/sprites/three';
import { ENGINE_VERSION } from 'display-engine/core';
import { Assets, Models, Packs } from './art.ts';

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
}
const hook: TestHook = { ready: false, info: { engine: ENGINE_VERSION } };
(globalThis as { __engineTest?: TestHook }).__engineTest = hook;

const WIDTH = 320, HEIGHT = 200, SCALE = 3, ROOM = 8, PIXELS_PER_METRE = 24;

async function draw(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.domElement.style.cssText = `width: ${WIDTH * SCALE}px; height: ${HEIGHT * SCALE}px; image-rendering: pixelated`;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#06070c');
  scene.fog = new THREE.Fog('#06070c', 2.5, 9);
  const camera = new THREE.PerspectiveCamera(70, WIDTH / HEIGHT, 0.05, 50);
  camera.position.set(0.4, 0.8, 2.6);
  camera.lookAt(0, 0.55, 0);

  const pack = await loadPack(Packs.main, threeAdapter({ pixelsPerUnit: PIXELS_PER_METRE }));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM, ROOM),
    new THREE.MeshBasicMaterial({ map: tileTexture(pack, Assets.linoleum, { repeat: [ROOM, ROOM] }) }));
  floor.rotation.x = -Math.PI / 2;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM, 2),
    new THREE.MeshBasicMaterial({ map: tileTexture(pack, Assets['ward-wall'], { repeat: [ROOM, 2] }) }));
  wall.position.set(0, 1, -ROOM / 2 + 1);
  scene.add(floor, wall);

  // The ghoul takes the scene's lights through its normal map.
  const lit = await loadPack(Packs.main, threeLitAdapter({ pixelsPerUnit: PIXELS_PER_METRE }), { normals: true });
  const ghoul = lit.sprite(Assets.ghoul, { state: 'walk', parent: scene });
  ghoul.at(-0.7, 0, 0).face(billboardAngle(Math.PI / 4, ghoul.node, camera)).update(150);

  // The warden is in metres. Scaled to 0.8 as in the crawler, so it stands at about the sprites' size.
  const warden = await riggedModel(new GLTFLoader(), Models.warden, { state: 'walk' });
  warden.object.scale.setScalar(0.8);
  scene.add(warden.object);
  warden.at(0.7, 0, -0.3).face(-Math.PI / 5).update(250, camera);

  const lamp = new THREE.PointLight('#ffc890', 2.6, 6, 1.4);
  lamp.position.set(0.7, 0.6, 2.4);
  scene.add(lamp, new THREE.AmbientLight('#8090b0', 0.35));

  renderer.render(scene, camera);

  const gl = renderer.getContext();
  hook.info = {
    engine: ENGINE_VERSION,
    webgl2: gl instanceof WebGL2RenderingContext,
    renderer: rendererName(gl),
    warden: {
      clips: Object.keys(warden.clips).sort(),
      bones: warden.info.rig.bones.length,
      lods: warden.lods.length,
    },
    ghoul: { state: 'walk' },
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
  };
  hook.ready = true;
}

function rendererName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

draw().catch((err: unknown) => {
  hook.error = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
  console.error(err);
});
