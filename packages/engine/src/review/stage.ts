// Draws models for the review page (docs/design/E26-review-page.md section 6): in a level's light, and as a silhouette. One hidden renderer draws
// every picture, because a browser allows a page only a few.

import {
  AnimationMixer, Box3, Color, LoopOnce, Mesh, MeshBasicMaterial, PerspectiveCamera, PointLight, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
  type AnimationClip, type Object3D,
} from 'three';
import { type Content } from '../content/index.ts';
import { disposeTree } from '../artgen/loaders.ts';
import { EnvironmentView, type ShadowSwitch } from '../render/lights.ts';

/** The camera's opening from top to bottom, in degrees: narrow, so that a model keeps its proportions. */
const OPENING = 30;
/** How much taller than the model the picture is, at least, to leave room for a swing. */
const ROOM = 1.35;
/** In how many moments of a clip its reach is measured. */
const MOMENTS = 12;
/** How far above the model the camera looks from, as a share of its distance. */
const RAISED = 0.18;

/** What the page knows of a level's light. */
export interface LevelLight {
  /** The level's `environment` block, with the theme's light for what it leaves out. */
  environment: unknown;
  /** One of its lamps, which the page puts near the model. */
  lamp?: { color: number; intensity: number; range: number; decay: number };
}

/** Where a level's lamp stands, seen from the model's middle: in front of it, to the left and above. Metres, at `LAMP_DISTANCE`. */
const LAMP_WAY = new Vector3(-0.6, 0.45, 0.66).normalize();
const LAMP_DISTANCE = 2;

const NO_SHADOWS: ShadowSwitch = { shadows: false, shadowMapSize: 0, localShadows: 0, localShadowSize: 0 };

/** The light for a model when no level's is chosen. It comes from in front, over the shoulder. */
const PLAIN = {
  background: 0x7d828a, ambient: { color: 0xffffff, intensity: 1.2 }, sun: { color: 0xffffff, intensity: 2.2, direction: [-0.5, -1, -0.9] },
};

/** No level can have this id. */
const PLAIN_ID = ':plain';

/** A model that the page can show. */
export class Shown {
  readonly root: Object3D;
  readonly clips: ReadonlyMap<string, AnimationClip>;
  readonly triangles: number;
  readonly bounds = new Box3();
  /** What it takes up at rest and in every state. */
  readonly reach = new Box3();
  readonly #mixer: AnimationMixer;
  #state = '';

  constructor(root: Object3D, clips: readonly AnimationClip[]) {
    this.root = root;
    this.clips = new Map(clips.map((c) => [c.name, c]));
    this.#mixer = new AnimationMixer(root);
    let triangles = 0;
    root.traverse((o) => {
      // The nearest level of detail is the one to approve. The game picks the others by distance.
      if (/_LOD[1-9]\d*$/.test(o.name)) o.visible = false;
      o.frustumCulled = false;
    });
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh !== true) return;
      triangles += (mesh.geometry.getIndex()?.count ?? mesh.geometry.getAttribute('position').count) / 3;
      this.bounds.expandByObject(mesh);
    });
    this.triangles = Math.round(triangles);
    this.reach.copy(this.bounds);
    for (const [state, clip] of this.clips) {
      for (let i = 0; i < MOMENTS; i++) {
        this.pose(state, (clip.duration * i) / MOMENTS, true);
        root.updateMatrixWorld(true);
        root.traverseVisible((o) => { if ((o as Mesh).isMesh === true) this.reach.expandByObject(o, true); });
      }
    }
    this.#mixer.stopAllAction();
    this.#state = '';
  }

  /** Takes the pose of a state after some seconds. A state that does not loop holds its end. */
  pose(state: string, seconds: number, loop: boolean): void {
    const clip = this.clips.get(state);
    if (clip === undefined) return;
    if (state !== this.#state) {
      this.#mixer.stopAllAction();
      this.#state = state;
    }
    const action = this.#mixer.clipAction(clip);
    if (!loop) {
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    if (!action.isRunning()) action.reset();
    action.play();
    this.#mixer.setTime(loop ? seconds % clip.duration : Math.min(seconds, clip.duration - 1e-4));
  }

  dispose(): void {
    this.#mixer.stopAllAction();
    this.#mixer.uncacheRoot(this.root);
    this.root.removeFromParent();
    disposeTree(this.root);
  }
}

/** Where the camera stands to show one or more models alike. */
export interface Framing { centre: number; tall: number; wide: number; /** How tall the picture is, as a share of `tall`. */ room: number }

/** The framing that holds every version, so that one that grew looks larger. */
export function frame(models: readonly Shown[]): Framing {
  const box = new Box3(), reach = new Box3();
  for (const m of models) { box.union(m.bounds); reach.union(m.reach); }
  const size = box.getSize(new Vector3());
  const centre = (box.min.y + box.max.y) / 2, tall = Math.max(size.y, 0.01);
  // It turns about x 0 and z 0, so what counts is how far it reaches from there.
  const far = Math.hypot(Math.max(-reach.min.x, reach.max.x), Math.max(-reach.min.z, reach.max.z));
  return {
    centre, tall, wide: Math.max(Math.hypot(size.x, size.z), 2 * far / ROOM, 0.01),
    room: Math.max(ROOM, (2.1 * Math.max(reach.max.y - centre, centre - reach.min.y)) / tall),
  };
}

/** How a picture is drawn. */
export interface Shot {
  framing: Framing;
  /** How tall the model is in the picture, in its pixels. */
  pixels: number;
  /** Radians that the model is turned. At 0 it faces the camera. */
  turn: number;
  /** The level whose light is used, `''` for a plain one, or a silhouette. */
  light: { level: string } | 'silhouette';
}

export class Stage {
  readonly #renderer: WebGLRenderer;
  readonly #camera = new PerspectiveCamera(OPENING);
  readonly #lit = new Scene();
  readonly #dark = new Scene();
  readonly #environment = new EnvironmentView(this.#lit);
  readonly #shade = new MeshBasicMaterial({ color: 0x101010 });
  readonly #lamp = new PointLight();
  #levels: Readonly<Record<string, LevelLight>> = {};
  #edition = 0;

  constructor() {
    this.#renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.#renderer.outputColorSpace = SRGBColorSpace;
    this.#dark.background = new Color(0xf0f0f0);
    this.#dark.overrideMaterial = this.#shade;
  }

  /** Each level's light, by the level's id. */
  setLevels(levels: Readonly<Record<string, LevelLight>>): void {
    this.#levels = levels;
    this.#edition++;
  }

  /** Draws a model on a canvas, which takes the picture's size. */
  draw(canvas: HTMLCanvasElement, model: Shown, shot: Shot): void {
    const { tall, wide, centre, room } = shot.framing;
    const metre = shot.pixels / tall;
    const height = Math.max(1, Math.round(tall * room * metre));
    const width = Math.max(1, Math.round(Math.max(wide * ROOM, tall * 0.6) * metre));
    // The renderer only grows, since a new size costs more than a part of the old one.
    const size = this.#renderer.domElement;
    if (size.width < width || size.height < height) this.#renderer.setSize(Math.max(size.width, width), Math.max(size.height, height), false);
    const distance = (tall * room) / 2 / Math.tan((OPENING / 2) * (Math.PI / 180));
    this.#camera.aspect = width / height;
    this.#camera.near = distance / 20;
    this.#camera.far = Math.max(distance * 10, 100);
    this.#camera.position.set(0, centre + distance * RAISED, distance * Math.sqrt(1 - RAISED * RAISED));
    this.#camera.lookAt(0, centre, 0);
    this.#camera.updateProjectionMatrix();
    this.#camera.updateMatrixWorld();

    const scene = shot.light === 'silhouette' ? this.#dark : this.#lit;
    if (shot.light !== 'silhouette') {
      const { level } = shot.light;
      const source = {
        hash: String(this.#edition),
        data: { kinds: {} },
        level: (id: string) => ({ blocks: { environment: id === PLAIN_ID ? PLAIN : this.#levels[id]?.environment } }),
      } as unknown as Pick<Content, 'hash' | 'level' | 'data'>;
      this.#environment.update(source, level === '' ? PLAIN_ID : level, NO_SHADOWS, this.#camera);
      const lamp = this.#levels[level]?.lamp;
      if (lamp === undefined) this.#lamp.removeFromParent();
      else {
        this.#lamp.color.setHex(lamp.color);
        this.#lamp.intensity = lamp.intensity;
        this.#lamp.distance = lamp.range;
        this.#lamp.decay = lamp.decay;
        this.#lamp.position.copy(LAMP_WAY).multiplyScalar(LAMP_DISTANCE + wide / 2);
        this.#lamp.position.y += centre;
        scene.add(this.#lamp);
      }
    }
    model.root.rotation.y = shot.turn;
    scene.add(model.root);
    this.#renderer.setViewport(0, 0, width, height);
    this.#renderer.setScissor(0, 0, width, height);
    this.#renderer.setScissorTest(true);
    this.#renderer.render(scene, this.#camera);
    model.root.removeFromParent();
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(size, 0, size.height - height, width, height, 0, 0, width, height);
  }

  /** Geometries and textures on the graphics card, for checks. */
  get memory(): { geometries: number; textures: number } {
    const { geometries, textures } = this.#renderer.info.memory;
    return { geometries, textures };
  }
}
