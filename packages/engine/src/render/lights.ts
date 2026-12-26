// Lights and the level's environment (docs/design/E3-render-and-art.md sections 4.1 and 4.3).

import {
  AmbientLight, BackSide, Color, DirectionalLight, Fog, Mesh, Object3D, PointLight, ShaderMaterial, SphereGeometry,
  SpotLight, Vector3, type Camera, type Scene,
} from 'three';
import { loadData, type DataOf, type Entity } from '../core/index.ts';
import { type Content, type Partial } from '../content/index.ts';
import { Environment, Light } from '../scene/index.ts';
import { type View, type ViewContext, type ViewType } from './views.ts';

type ShadowMap = NonNullable<PointLight['shadow']['map']>;

const fitAhead = new Vector3();
const fitCentre = new Vector3();
const fitSide = new Vector3();
const fitUp = new Vector3();

/** Whether lights may cast shadows now: set by the quality. */
export interface ShadowSwitch {
  shadows: boolean;
  shadowMapSize: number;
  /** How many point and spot lights may cast shadows in one frame: the nearest to the camera that ask to. */
  localShadows: number;
  /** Pixels a side of a point or spot light's shadow map. */
  localShadowSize: number;
  /** Metres across the sun's shadow box (E16). */
  shadowDistance?: number;
  /** Lamp shadows are redrawn every this many frames, staggered (E16). */
  localShadowEvery?: number;
  /** Frames drawn so far, for staggering lamp shadow redraws. */
  frame?: number;
  /** Shadow maps no light holds now, kept to hand to the next light that gets a shadow (`releaseShadowMap`). */
  spare?: ShadowMap[];
}

/** Stops a light's shadow and puts its map aside, so maps exist only for the lights drawing a shadow now. */
function dropShadow(light: PointLight | SpotLight, shadows: ShadowSwitch): void {
  light.castShadow = false;
  releaseShadowMap(light, shadows);
}

/**
 * Takes a point or spot light's shadow map away from it. three.js never frees the depth cube of a point light's map
 * (its texture is not marked as uploaded, so dispose skips it), so each disposed map leaked a texture. Maps are
 * therefore kept and handed to the next light that gets a shadow (`giveShadowMap`); only a map of the wrong size, or
 * one past the `local-shadows` that can be in use at once, is disposed.
 */
function releaseShadowMap(light: PointLight | SpotLight, shadows: ShadowSwitch): void {
  const map = light.shadow.map;
  if (map === null) return;
  light.shadow.map = null;
  const spare = (shadows.spare ??= []);
  if (map.width === shadows.localShadowSize && spare.length < shadows.localShadows * 2) spare.push(map);
  else disposeShadowMap(map);
}

/** Gives a light that is about to draw a shadow a kept map of its kind, if there is one. */
function giveShadowMap(light: PointLight | SpotLight, shadows: ShadowSwitch): void {
  if (light.shadow.map !== null || shadows.spare === undefined) return;
  const cube = (light as PointLight).isPointLight === true;
  const i = shadows.spare.findIndex((m) => (m as { isWebGLCubeRenderTarget?: boolean }).isWebGLCubeRenderTarget === cube
    && m.width === shadows.localShadowSize);
  if (i >= 0) light.shadow.map = shadows.spare.splice(i, 1)[0]!;
}

function disposeShadowMap(map: ShadowMap): void {
  map.depthTexture?.dispose();
  map.dispose();
}

/** Frees a directional light's shadow map (its depth texture is freed with it). */
function freeShadowMap(light: DirectionalLight): void {
  if (light.shadow.map === null) return;
  disposeShadowMap(light.shadow.map);
  light.shadow.map = null;
}

/**
 * Gives shadows to the point and spot lights nearest the camera that ask for them, up to the quality's
 * `local-shadows`. A light with no shadow shines through walls, so a dungeon's lamps ask for one; each such shadow
 * draws the scene six more times (a point light) or once more (a spot), so only the nearest few pay for it.
 */
export function pickLocalShadows(scene: Object3D, camera: Camera, shadows: ShadowSwitch): number {
  const wanting: { light: PointLight | SpotLight; d: number }[] = [];
  const at = new Vector3();
  const eye = camera.getWorldPosition(new Vector3());
  scene.traverseVisible((o) => {
    const light = o as PointLight | SpotLight;
    if (!(light as PointLight).isPointLight && !(light as SpotLight).isSpotLight) return;
    if (light.userData['wantsShadow'] !== true || !shadows.shadows) { dropShadow(light, shadows); return; }
    wanting.push({ light, d: light.getWorldPosition(at).distanceToSquared(eye) });
  });
  wanting.sort((a, b) => a.d - b.d);
  const every = Math.max(1, shadows.localShadowEvery ?? 1);
  const frame = shadows.frame ?? 0;
  wanting.forEach((w, i) => {
    if (i < shadows.localShadows) {
      const fresh = w.light.shadow.map === null || !w.light.castShadow;
      giveShadowMap(w.light, shadows);
      w.light.castShadow = true;
      // Redrawn every n-th frame, lamps taking turns, unless the light has just been given a map (E16 design note 1.6).
      w.light.shadow.autoUpdate = every === 1;
      if (every > 1) w.light.shadow.needsUpdate = fresh || (frame + i) % every === 0;
    } else dropShadow(w.light, shadows);
  });
  return Math.min(wanting.length, shadows.localShadows);
}

class LightView implements View {
  readonly object = new Object3D();
  #kind = '';
  #light: PointLight | SpotLight | DirectionalLight | undefined;
  readonly #target = new Object3D();
  readonly #shadows: ShadowSwitch;

  constructor(shadows: ShadowSwitch) {
    this.#shadows = shadows;
    this.object.name = 'light';
    this.#target.position.set(0, 0, 1);
    this.object.add(this.#target);
  }

  update(ctx: ViewContext, e: Entity): void {
    const data = ctx.world.get(e, Light)!;
    if (data.kind !== this.#kind) {
      this.#drop();
      this.#kind = data.kind;
      const light = data.kind === 'point' ? new PointLight()
        : data.kind === 'spot' ? new SpotLight() : new DirectionalLight();
      if (light instanceof SpotLight || light instanceof DirectionalLight) light.target = this.#target;
      this.#light = light;
      this.object.add(light);
    }
    const light = this.#light!;
    light.color.setHex(data.color);
    light.intensity = data.intensity;
    if (light instanceof PointLight || light instanceof SpotLight) {
      light.distance = data.range;
      light.decay = data.decay;
    }
    if (light instanceof SpotLight) light.angle = data.angle;
    const cast = data.castShadow && this.#shadows.shadows;
    // Point and spot lights are rationed each frame by `pickLocalShadows`; the sun-like directional light is not.
    if (light instanceof DirectionalLight) light.castShadow = cast;
    else light.userData['wantsShadow'] = cast;
    if (!(light instanceof DirectionalLight)) {
      light.shadow.bias = -0.0005;
      light.shadow.normalBias = 0.02;
      if (light instanceof PointLight) light.shadow.camera.near = 0.05;
    }
    const size = light instanceof DirectionalLight ? this.#shadows.shadowMapSize : this.#shadows.localShadowSize;
    if (cast && light.shadow.mapSize.x !== size) {
      light.shadow.mapSize.set(size, size);
      if (light instanceof DirectionalLight) freeShadowMap(light);
      else releaseShadowMap(light, this.#shadows);
    }
  }

  #drop(): void {
    if (this.#light === undefined) return;
    this.object.remove(this.#light);
    if (this.#light instanceof DirectionalLight) freeShadowMap(this.#light);
    else releaseShadowMap(this.#light, this.#shadows);
    this.#light.dispose();
    this.#light = undefined;
  }

  dispose(): void {
    this.#drop();
  }
}

/** The view for `Light`. */
export function lightView(shadows: ShadowSwitch): ViewType {
  return { name: 'light', needs: [Light], create: () => new LightView(shadows) };
}

type EnvironmentData = DataOf<typeof Environment.schema>;

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SKY_FRAGMENT = /* glsl */ `
uniform vec3 top;
uniform vec3 bottom;
uniform vec3 horizon;
uniform float useHorizon;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform float sunCos;
uniform float stars;
uniform float seed;
varying vec3 vDir;

float hash3(vec3 p) {
  p = fract(p * 0.1031 + seed * 0.0137);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 d = normalize(vDir);
  vec3 col;
  if (useHorizon > 0.5) {
    col = d.y >= 0.0 ? mix(horizon, top, pow(clamp(d.y, 0.0, 1.0), 0.6))
                     : mix(horizon, bottom, pow(clamp(-d.y, 0.0, 1.0), 0.6));
  } else {
    col = mix(bottom, top, clamp(d.y * 0.5 + 0.5, 0.0, 1.0));
  }
  if (stars > 0.0 && d.y > 0.0) {
    vec3 cell = floor(d * 160.0);
    float h = hash3(cell);
    if (h < stars * 0.05) {
      vec3 centre = (cell + 0.5) / 160.0;
      float glow = smoothstep(0.0035, 0.0, length(d - normalize(centre)));
      col += vec3(glow) * clamp(d.y * 4.0, 0.0, 1.0) * (0.6 + 0.4 * fract(h * 97.0));
    }
  }
  if (sunCos < 1.0) {
    float c = dot(d, sunDir);
    col = mix(col, sunColor, smoothstep(sunCos - 0.0004, sunCos + 0.0004, c));
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** The current level's look on a scene: background, fog, ambient light, sky dome and sun. */
export class EnvironmentView {
  readonly #scene: Scene;
  readonly #ambient = new AmbientLight(0xffffff, 0.2);
  readonly #sun = new DirectionalLight();
  readonly #sky: Mesh<SphereGeometry, ShaderMaterial>;
  readonly #sunDirection = new Vector3(0, -1, 0);
  #key = '';
  /** The far limit fog and the sky dome stay inside, in metres. */
  drawDistance = 80;

  constructor(scene: Scene) {
    this.#scene = scene;
    this.#sky = new Mesh(new SphereGeometry(1, 24, 12), new ShaderMaterial({
      uniforms: {
        top: { value: new Color() },
        bottom: { value: new Color() },
        horizon: { value: new Color() },
        useHorizon: { value: 0 },
        sunDir: { value: new Vector3(0, 1, 0) },
        sunColor: { value: new Color() },
        sunCos: { value: 2 },
        stars: { value: 0 },
        seed: { value: 0 },
      },
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: BackSide,
      depthWrite: false,
      fog: false,
    }));
    this.#sky.name = 'sky';
    this.#sky.renderOrder = -1;
    this.#sky.frustumCulled = false;
    this.#sun.name = 'sun';
    this.#sun.position.set(0, 0, 0);
    this.#ambient.name = 'ambient';
    scene.add(this.#ambient);
  }

  /** Applies the level's environment block when the level or the content changed. */
  update(content: Pick<Content, 'hash' | 'level'>, level: string, shadows: ShadowSwitch, camera: Camera): void {
    const key = `${content.hash}|${level}|${shadows.shadows}|${shadows.shadowMapSize}|${shadows.shadowDistance}|`
      + `${this.drawDistance}`;
    if (key !== this.#key) {
      this.#key = key;
      const record = level === '' ? undefined : content.level(level)?.blocks['environment'];
      this.#apply(loadData(Environment.schema, (record ?? {}) as Partial, 'environment'), shadows);
    }
    if (this.#sky.parent !== null) {
      this.#sky.position.copy(camera.position);
      this.#sky.scale.setScalar(this.drawDistance * 0.9);
    }
    if (this.#sun.parent !== null) this.#fitSun(camera, shadows);
  }

  /**
   * Keeps the sun's shadow box around what the camera looks at (E16 design note 1.6): centred half the shadow distance
   * along the view, `shadow-distance` across, and moved in whole shadow texels so its edges do not crawl as the camera
   * moves.
   */
  #fitSun(camera: Camera, shadows: ShadowSwitch): void {
    const across = Math.max(1, shadows.shadowDistance ?? 30);
    camera.getWorldDirection(fitAhead);
    camera.getWorldPosition(fitCentre).addScaledVector(fitAhead, across / 2);
    if (shadows.shadows && shadows.shadowMapSize > 0) {
      // Snap the centre to the shadow map's texels, measured across the light's view.
      const texel = across / shadows.shadowMapSize;
      fitSide.set(0, 1, 0).cross(this.#sunDirection);
      if (fitSide.lengthSq() < 1e-6) fitSide.set(1, 0, 0);
      fitSide.normalize();
      fitUp.crossVectors(this.#sunDirection, fitSide).normalize();
      const a = Math.round(fitCentre.dot(fitSide) / texel) * texel;
      const b = Math.round(fitCentre.dot(fitUp) / texel) * texel;
      const c = fitCentre.dot(this.#sunDirection);
      fitCentre.copy(fitSide).multiplyScalar(a).addScaledVector(fitUp, b).addScaledVector(this.#sunDirection, c);
      const cam = this.#sun.shadow.camera;
      const half = across / 2;
      if (cam.right !== half || cam.far !== across * 3) {
        cam.left = cam.bottom = -half;
        cam.right = cam.top = half;
        cam.near = 0.5;
        cam.far = across * 3;
        cam.updateProjectionMatrix();
      }
    }
    this.#sun.target.position.copy(fitCentre);
    this.#sun.position.copy(fitCentre).addScaledVector(this.#sunDirection, -across * 1.5);
    this.#sun.target.updateMatrixWorld();
  }

  #apply(env: EnvironmentData, shadows: ShadowSwitch): void {
    const scene = this.#scene;
    scene.background = env.background === null ? new Color(0x000000) : new Color(env.background);
    scene.fog = env.fog === null ? null : new Fog(env.fog.color, env.fog.near, Math.min(env.fog.far, this.drawDistance));
    this.#ambient.color.setHex(env.ambient?.color ?? 0xffffff);
    this.#ambient.intensity = env.ambient?.intensity ?? 0.2;
    if (env.sky === null) {
      scene.remove(this.#sky);
    } else {
      const u = this.#sky.material.uniforms;
      u['top']!.value.setHex(env.sky.top);
      u['bottom']!.value.setHex(env.sky.bottom);
      u['useHorizon']!.value = env.sky.horizon === null ? 0 : 1;
      if (env.sky.horizon !== null) u['horizon']!.value.setHex(env.sky.horizon);
      // The disc is drawn towards the sun: the opposite of the way its light travels.
      const toSun = env.sun === null ? new Vector3(0, 1, 0) : env.sun.direction.clone().normalize().negate();
      u['sunDir']!.value.copy(toSun);
      u['sunColor']!.value.setHex(env.sun?.color ?? 0xffffff);
      u['sunCos']!.value = env.sky.sunSize > 0 && env.sun !== null ? Math.cos(env.sky.sunSize / 2) : 2;
      u['stars']!.value = Math.min(1, Math.max(0, env.sky.stars));
      u['seed']!.value = env.sky.seed % 1000;
      scene.add(this.#sky);
    }
    if (env.sun === null) {
      scene.remove(this.#sun, this.#sun.target);
    } else {
      this.#sun.color.setHex(env.sun.color);
      this.#sun.intensity = env.sun.intensity;
      this.#sunDirection.copy(env.sun.direction).normalize();
      this.#sun.castShadow = shadows.shadows;
      if (shadows.shadows) {
        this.#sun.shadow.mapSize.set(shadows.shadowMapSize, shadows.shadowMapSize);
        this.#sun.shadow.map?.dispose();
        this.#sun.shadow.map = null;
        // The box is sized each frame by `#fitSun`.
        this.#sun.shadow.camera.right = 0;
      }
      scene.add(this.#sun, this.#sun.target);
    }
  }

  dispose(): void {
    this.#scene.remove(this.#ambient, this.#sun, this.#sun.target, this.#sky);
    this.#sky.geometry.dispose();
    this.#sky.material.dispose();
    this.#sun.shadow.map?.dispose();
    this.#sun.dispose();
    this.#ambient.dispose();
  }
}
