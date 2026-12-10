// Sprite stand-ins (docs/design/E16-effects-and-performance.md section 1.5): far from the camera a model draws as a
// billboard baked from it. The first entity of a model that needs one renders the model from eight headings into an
// atlas, unlit so palette keys stay exact; every distant entity of the model is then one instance of one batch.

import {
  Box3, Color, Mesh, MeshBasicMaterial, MeshLambertMaterial, NearestFilter, OrthographicCamera, PlaneGeometry, SRGBColorSpace,
  Scene, Vector3, Vector4, WebGLRenderTarget, type Material, type Object3D, type WebGLRenderer,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Headings baked, around the model: the first from straight in front (+z). */
export const STAND_IN_HEADINGS = 8;

/** A model's baked stand-in: the quad and the material every instance shares. */
export interface StandIn {
  readonly key: string;
  readonly geometry: PlaneGeometry;
  readonly material: MeshLambertMaterial;
  /** Metres across and high of the baked frame. */
  readonly size: number;
}

interface Entry {
  standIn: StandIn;
  target: WebGLRenderTarget;
  users: number;
}

type Shader = Parameters<Material['onBeforeCompile']>[0];

const VERTEX_HEAD = /* glsl */ `
varying float vStandInHeading;
`;

/** Turns the quad to the camera about +y, and picks the baked heading the camera sees. Replaces `project_vertex`. */
const PROJECT = /* glsl */ `
#ifdef USE_INSTANCING
  mat4 standInModel = modelMatrix * instanceMatrix;
#else
  mat4 standInModel = modelMatrix;
#endif
  vec3 standInCentre = (standInModel * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float standInScale = length(standInModel[0].xyz);
  vec3 standInTo = cameraPosition - standInCentre;
  standInTo.y = 0.0;
  standInTo = length(standInTo) > 0.0001 ? normalize(standInTo) : vec3(0.0, 0.0, 1.0);
  vec3 standInRight = normalize(cross(vec3(0.0, 1.0, 0.0), standInTo));
  vec3 standInWorld = standInCentre + standInRight * transformed.x * standInScale + vec3(0.0, transformed.y * standInScale, 0.0);
  vec4 mvPosition = viewMatrix * vec4(standInWorld, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vec3 standInForward = normalize((standInModel * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  vec3 standInSide = normalize((standInModel * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  float standInAngle = atan(dot(standInTo, standInSide), dot(standInTo, standInForward));
  float standInStep = 6.28318530718 / float(${STAND_IN_HEADINGS});
  vStandInHeading = mod(floor(standInAngle / standInStep + 0.5) + float(${STAND_IN_HEADINGS}), float(${STAND_IN_HEADINGS}));
`;

/** The heading's cell of the atlas. */
const FRAGMENT_HEAD = /* glsl */ `
varying float vStandInHeading;
`;
const MAP = /* glsl */ `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, vec2((vMapUv.x + vStandInHeading) / float(${STAND_IN_HEADINGS}), vMapUv.y));
  diffuseColor *= sampledDiffuseColor;
#endif
`;

/** The stand-in shader on a Lambert material: a camera-facing quad whose light falls as on an upright card. */
function patch(shader: Shader): void {
  shader.vertexShader = VERTEX_HEAD + shader.vertexShader
    .replace('#include <project_vertex>', PROJECT)
    // Light it as a card facing the camera, tipped up a little, rather than as the flat quad it is.
    .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalize((viewMatrix * vec4(0.0, 0.5, 0.0, 0.0)).xyz'
      + ' + vec3(0.0, 0.0, 1.0));');
  shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader.replace('#include <map_fragment>', MAP);
}

const box = new Box3();
const size = new Vector3();
const centre = new Vector3();
const saveViewport = new Vector4();
const saveScissor = new Vector4();
const saveClear = new Color();

/** Baked stand-ins, one per model asset key, freed when the last entity of the model lets go. */
export class StandIns {
  readonly #renderer: WebGLRenderer;
  readonly #entries = new Map<string, Entry>();
  readonly #byStandIn = new Map<StandIn, Entry>();

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
  }

  /** The stand-in of a model, baking it from `source` (a loaded model, not changed) the first time. */
  acquire(key: string, source: Object3D, pixels: number): StandIn {
    const hit = this.#entries.get(key);
    if (hit !== undefined) {
      hit.users += 1;
      return hit.standIn;
    }
    const entry = this.#bake(key, source, Math.max(8, pixels));
    this.#entries.set(key, entry);
    this.#byStandIn.set(entry.standIn, entry);
    return entry.standIn;
  }

  release(standIn: StandIn): void {
    const entry = this.#byStandIn.get(standIn);
    if (entry === undefined) return;
    entry.users -= 1;
    if (entry.users > 0) return;
    this.#free(entry);
  }

  /** Stand-ins baked and alive. */
  get size(): number {
    return this.#entries.size;
  }

  dispose(): void {
    for (const entry of [...this.#entries.values()]) this.#free(entry);
  }

  #free(entry: Entry): void {
    this.#entries.delete(entry.standIn.key);
    this.#byStandIn.delete(entry.standIn);
    entry.target.dispose();
    entry.standIn.geometry.dispose();
    entry.standIn.material.dispose();
  }

  #bake(key: string, source: Object3D, pixels: number): Entry {
    const renderer = this.#renderer;
    const copy = cloneSkinned(source);
    const scene = new Scene();
    scene.add(copy);
    // Unlit copies of the materials, so a texel draws as its exact colour.
    const made: MeshBasicMaterial[] = [];
    copy.traverse((o) => {
      // Only the first level of detail: the others are the same shape with fewer triangles.
      if (/_LOD[1-9]\d*$/.test(o.name)) o.visible = false;
      const mesh = o as Mesh;
      if (mesh.isMesh !== true) return;
      const swap = (m: Material): Material => {
        const lit = m as MeshBasicMaterial;
        const basic = new MeshBasicMaterial({
          map: lit.map ?? null, color: lit.color ?? new Color(1, 1, 1), alphaTest: Math.max(lit.alphaTest ?? 0, 0.5),
          side: lit.side, vertexColors: lit.vertexColors,
        });
        made.push(basic);
        return basic;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
      mesh.castShadow = mesh.receiveShadow = false;
    });
    copy.updateMatrixWorld(true);
    box.setFromObject(copy, true);
    box.getSize(size);
    box.getCenter(centre);
    const frame = Math.max(size.y, Math.hypot(size.x, size.z)) * 1.05;
    const camera = new OrthographicCamera(-frame / 2, frame / 2, frame / 2, -frame / 2, 0.01, frame * 4);
    const target = new WebGLRenderTarget(pixels * STAND_IN_HEADINGS, pixels, {
      minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: true,
    });
    target.texture.colorSpace = SRGBColorSpace;
    target.texture.generateMipmaps = false;

    const lastTarget = renderer.getRenderTarget();
    renderer.getViewport(saveViewport);
    renderer.getScissor(saveScissor);
    const lastScissorTest = renderer.getScissorTest();
    renderer.getClearColor(saveClear);
    const lastAlpha = renderer.getClearAlpha();
    const lastShadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.setScissorTest(true);
    // The quad stands on the model's feet, centred on its middle across.
    const lookY = box.min.y + frame / 2;
    for (let k = 0; k < STAND_IN_HEADINGS; k++) {
      const a = (k / STAND_IN_HEADINGS) * Math.PI * 2;
      camera.position.set(centre.x + Math.sin(a) * frame * 2, lookY, centre.z + Math.cos(a) * frame * 2);
      camera.lookAt(centre.x, lookY, centre.z);
      camera.updateMatrixWorld();
      renderer.setViewport(k * pixels, 0, pixels, pixels);
      renderer.setScissor(k * pixels, 0, pixels, pixels);
      renderer.clear();
      renderer.render(scene, camera);
    }
    renderer.setRenderTarget(lastTarget);
    renderer.setViewport(saveViewport);
    renderer.setScissor(saveScissor);
    renderer.setScissorTest(lastScissorTest);
    renderer.setClearColor(saveClear, lastAlpha);
    renderer.shadowMap.autoUpdate = lastShadows;
    for (const m of made) m.dispose();
    copy.traverse((o) => { (o as { skeleton?: { dispose(): void } }).skeleton?.dispose(); });

    const geometry = new PlaneGeometry(frame, frame).translate(0, frame / 2 + (box.min.y), 0);
    const material = new MeshLambertMaterial({ map: target.texture, alphaTest: 0.5 });
    material.name = `stand-in ${key}`;
    material.onBeforeCompile = patch;
    material.customProgramCacheKey = () => 'stand-in';
    return { standIn: { key, geometry, material, size: frame }, target, users: 1 };
  }
}
