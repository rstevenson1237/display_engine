// Greybox shapes, and tiles on them (docs/design/E3-render-and-art.md sections 4.1 and 6). Geometry is shared per kind
// and size, and materials per colour or tile, through the asset store, so a thousand crates cost one of each.

import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute,
  IcosahedronGeometry, Matrix4, Mesh, MeshLambertMaterial, PlaneGeometry, SphereGeometry, Vector3, type Material,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type AssetStore, type Handle, type Loader } from '../assets/index.ts';
import { loadData, type DataOf, type Entity } from '../core/index.ts';
import { ArtSurface, Recolor, Shape, ShapeFormKind, SpriteKind } from '../scene/index.ts';
import { type Content, type Partial } from '../content/index.ts';
import { type View, type ViewContext, type ViewType } from './views.ts';
import { type BatchSlot } from './batch.ts';
import { INSTANCED, VERTEX_KEYS, type Palettes } from './palette.ts';

type ShapeData = DataOf<typeof Shape.schema>;
type ShapeKind = ShapeData['kind'];
type FormData = DataOf<typeof ShapeFormKind.schema>;

const n = (v: number): string => String(Math.round(v * 1000) / 1000);

/** The asset key of a shape's geometry. With `tileSize`, its UVs are in tiles, so a repeating texture tiles in metres. */
export function geometryKey(kind: ShapeKind, x: number, y: number, z: number, tileSize?: number, detail = 0): string {
  const tile = tileSize === undefined ? '' : n(tileSize);
  const rest = detail === 0 ? (tile === '' ? '' : `:${tile}`) : `:${tile}:${detail}`;
  return `geometry:${kind}:${n(x)},${n(y)},${n(z)}${rest}`;
}

/** The asset key of a form's geometry. The content hash is in it, so an edited form is built again. */
function formKey(shape: ShapeData, content: Content, tileSize?: number): string {
  const { x, y, z } = shape.size;
  const tile = tileSize === undefined ? '' : n(tileSize);
  return `geometry:form:${n(x)},${n(y)},${n(z)}:${tile}:${shape.detail}:${shape.color}:${content.hash}:${shape.form}`;
}

const MAX_SIDES = 64;
const MAX_SPLITS = 5;

/** The sides of a round kind: `detail` within its limits, or the kind's usual number for 0. */
const sides = (detail: number, usual: number): number => (detail <= 0 ? usual : Math.min(MAX_SIDES, Math.max(3, detail)));

/** An icosahedron that fills a box of 1 m about the origin. Its normals point outwards from the middle, for smooth shading. */
function unitIcosahedron(detail: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, Math.min(MAX_SPLITS, Math.max(0, detail)));
  const p = g.getAttribute('position');
  g.setAttribute('normal', p.clone());
  g.normalizeNormals();
  // It reaches equally far along each axis, so one factor fits all three and it stays regular.
  g.computeBoundingBox();
  const s = 0.5 / g.boundingBox!.max.y;
  return g.scale(s, s, s);
}

/** Builds a shape that stands on y = 0 with the given bounding box. A plane lies flat, x by z. `detail` is as on `Shape`. */
export function buildGeometry(
  kind: ShapeKind, x: number, y: number, z: number, tileSize?: number, detail = 0,
): BufferGeometry {
  let g: BufferGeometry;
  switch (kind) {
    case 'box': {
      g = new BoxGeometry(x, y, z);
      if (tileSize !== undefined) {
        // Faces in order +x, -x, +y, -y, +z, -z; each face's UVs run 0..1 across its two sides.
        const sides: [number, number][] = [[z, y], [z, y], [x, z], [x, z], [x, y], [x, y]];
        scaleUvByGroup(g, sides.map(([u, v]) => [u / tileSize, v / tileSize]));
      }
      return g.translate(0, y / 2, 0);
    }
    case 'plane':
      g = new PlaneGeometry(x, z).rotateX(-Math.PI / 2);
      if (tileSize !== undefined) scaleUv(g, x / tileSize, z / tileSize);
      return g;
    case 'sphere':
      g = new SphereGeometry(0.5, sides(detail, 16), Math.max(2, Math.round(sides(detail, 16) * 0.75)));
      break;
    case 'icosahedron':
      g = unitIcosahedron(detail);
      break;
    case 'capsule': {
      const around = sides(detail, 12);
      const r = Math.min(x, z) / 2;
      g = new CapsuleGeometry(r, Math.max(y - 2 * r, 0), Math.max(1, Math.round(around / 3)), around)
        .scale(x / (2 * r), y / Math.max(y, 2 * r), z / (2 * r));
      if (tileSize !== undefined) scaleUv(g, (Math.PI * Math.max(x, z)) / tileSize, y / tileSize);
      return g.translate(0, y / 2, 0);
    }
    case 'cylinder':
      g = new CylinderGeometry(0.5, 0.5, 1, sides(detail, 16));
      break;
    case 'cone':
      g = new ConeGeometry(0.5, 1, sides(detail, 16));
      break;
  }
  g.scale(x, y, z);
  if (tileSize !== undefined) scaleUv(g, (Math.PI * Math.max(x, z)) / tileSize, y / tileSize);
  return g.translate(0, y / 2, 0);
}

/**
 * Merges a form's parts into one geometry, stretched from the form's own size to `size`. Each part's colour is in the
 * vertices, `color` where a part names none. `detail` is for the round parts that give none, but
 * not for an icosahedron, whose detail counts something else.
 */
export function buildForm(form: FormData, size: Vector3, color: number, detail = 0, tileSize?: number): BufferGeometry {
  const stretch = new Matrix4().makeScale(size.x / form.size.x, size.y / form.size.y, size.z / form.size.z);
  const one = new Vector3(1, 1, 1);
  const c = new Color();
  const parts = form.parts.map((part) => {
    const cut = part.detail === 0 && part.kind !== 'icosahedron' ? detail : part.detail;
    const made = buildGeometry(part.kind, part.size.x, part.size.y, part.size.z, tileSize, cut);
    // The merge takes parts that are all indexed or all not, and an icosahedron is not.
    const g = made.index === null ? made : made.toNonIndexed();
    if (g !== made) made.dispose();
    g.applyMatrix4(new Matrix4().compose(part.at, part.turn, one).premultiply(stretch));
    c.setHex(part.color ?? color);
    const count = g.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    return g;
  });
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

function scaleUv(g: BufferGeometry, u: number, v: number): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
}

function scaleUvByGroup(g: BufferGeometry, scales: [number, number][]): void {
  const uv = g.getAttribute('uv');
  const index = g.getIndex()!;
  g.groups.forEach((group, gi) => {
    const [u, v] = scales[gi]!;
    const seen = new Set<number>();
    for (let i = group.start; i < group.start + group.count; i++) {
      const vi = index.getX(i);
      if (seen.has(vi)) continue;
      seen.add(vi);
      uv.setXY(vi, uv.getX(vi) * u, uv.getY(vi) * v);
    }
  });
}

/**
 * Loaders for `geometry:<kind>:<x>,<y>,<z>[:<tile size>[:<detail>]]`, the geometry of the forms in `content`,
 * `material:<#rrggbb>`, `material:parts` (each vertex's own colour) and `material:tile:<pack>/<id>`. A material key may end in
 * `:flat` or `:smooth`.
 */
export function greyboxLoaders(content: Content): Record<string, Loader> {
  return {
    geometry: (id) => {
      const [kind, size, tile, detail, color, , ...name] = id.split(':') as [string, string, ...string[]];
      const [x, y, z] = size.split(',').map(Number) as [number, number, number];
      const tileSize = tile === undefined || tile === '' ? undefined : Number(tile);
      const g = kind === 'form'
        ? buildForm(content.get(ShapeFormKind, name.join(':')), new Vector3(x, y, z), Number(color), Number(detail), tileSize)
        : buildGeometry(kind as ShapeKind, x, y, z, tileSize, Number(detail ?? 0));
      return { value: g, dispose: () => g.dispose() };
    },
    material: async (key, store) => {
      const shading = /:(flat|smooth)$/.exec(key);
      const id = shading === null ? key : key.slice(0, shading.index);
      if (id.startsWith('tile:')) {
        const tile = store.acquire<Texture>(id);
        try {
          const texture = await tile.ready;
          const m = new MeshLambertMaterial({ map: texture, flatShading: shading?.[1] === 'flat' });
          return { value: m, dispose: () => { m.dispose(); store.release(tile); } };
        } catch (err) {
          store.release(tile);
          throw err;
        }
      }
      const flatShading = shading?.[1] !== 'smooth';
      if (id === 'parts') {
        const m = new MeshLambertMaterial({ vertexColors: true, flatShading });
        m.userData[VERTEX_KEYS] = true;
        return { value: m, dispose: () => m.dispose() };
      }
      const m = new MeshLambertMaterial({ color: Number.parseInt(id.slice(1), 16), flatShading });
      return { value: m, dispose: () => m.dispose() };
    },
  };
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** An entity's geometry and material keys. The material is its tile when it has an `ArtSurface`, else its colours. */
function keysFor(shape: ShapeData, surface: DataOf<typeof ArtSurface.schema> | undefined,
  content: Content): { geometry: string; material: string } {
  const formed = shape.form !== '' && content.has(ShapeFormKind, shape.form);
  const geometry = (tileSize?: number): string => (formed ? formKey(shape, content, tileSize)
    : geometryKey(shape.kind, shape.size.x, shape.size.y, shape.size.z, tileSize, shape.detail));
  const shading = shape.shading === 'auto' ? '' : `:${shape.shading}`;
  if (surface !== undefined && content.has(SpriteKind, surface.tile)) {
    const pack = content.get(SpriteKind, surface.tile).pack;
    return {
      geometry: geometry(surface.tileSize),
      material: `material:tile:${pack}/${surface.tile}${shading}`,
    };
  }
  return {
    geometry: geometry(),
    material: `material:${formed ? 'parts' : hex(shape.color)}${shading}`,
  };
}

/**
 * The material an entity draws with once its palette is applied: the source, or a palette copy of it (E16 design note
 * 1.2). Keeps the copy until the source, palette or row changes.
 */
export class PaletteSwap {
  #key = '';
  #material: Material | undefined;
  readonly #palettes: Palettes;

  constructor(palettes: Palettes) {
    this.#palettes = palettes;
  }

  /** `source` in `palette`'s row `row` (an index, or `INSTANCED`); `source` itself with no palette. */
  apply(source: Material, palette: string | undefined, row: number | typeof INSTANCED): Material {
    if (palette === undefined || row === -1) {
      this.release();
      return source;
    }
    const key = `${source.uuid}|${palette}|${row}`;
    if (key !== this.#key) {
      this.release();
      this.#key = key;
      this.#material = this.#palettes.material(source, palette, row);
    }
    return this.#material!;
  }

  release(): void {
    if (this.#material !== undefined) this.#palettes.release(this.#material);
    this.#material = undefined;
    this.#key = '';
  }
}

class ShapeView implements View {
  readonly object = new Mesh();
  #key = '';
  #geometry: Handle<BufferGeometry> | undefined;
  #material: Handle<MeshLambertMaterial> | undefined;
  /** Shown while the material loads (the shape's colour) or after it failed (the placeholder checks). */
  #fallback: Handle<MeshLambertMaterial> | undefined;
  readonly #store: AssetStore;
  readonly #swap: PaletteSwap;
  #slot: BatchSlot | undefined;
  #slotKey = '';

  constructor(ctx: ViewContext) {
    this.#store = ctx.assets;
    this.#swap = new PaletteSwap(ctx.palettes);
    this.object.name = 'shape';
  }

  update(ctx: ViewContext, e: Entity): void {
    const shape = ctx.world.get(e, Shape)!;
    if (shape.form !== '' && !ctx.content.has(ShapeFormKind, shape.form)) {
      ctx.warn(`form:${shape.form}`, `shape names no shape-form "${shape.form}": drawing its kind`);
    }
    const keys = keysFor(shape, ctx.world.get(e, ArtSurface), ctx.content);
    const key = `${keys.geometry}|${keys.material}`;
    if (key !== this.#key) {
      this.#release();
      this.#key = key;
      this.#geometry = this.#store.acquire(keys.geometry);
      this.#material = this.#store.acquire(keys.material);
    }
    if (this.#geometry!.value !== undefined) this.object.geometry = this.#geometry!.value;
    const material = this.#material!;
    let source: Material | undefined;
    if (material.value !== undefined) {
      source = material.value;
      this.#dropFallback();
    } else {
      const want = material.failed ? 'placeholder:material' : `material:${hex(shape.color)}`;
      if (this.#fallback?.key !== want) {
        this.#dropFallback();
        this.#fallback = this.#store.acquire(want);
      }
      source = this.#fallback.value;
    }
    const recolor = ctx.world.get(e, Recolor);
    const row = recolor === undefined ? -1 : ctx.palettes.row(recolor.palette, recolor.row);
    if (source !== undefined) {
      this.object.material = this.#swap.apply(source, recolor?.palette, shape.batch && row >= 0 ? INSTANCED : row);
    }
    this.object.castShadow = shape.castShadow;
    this.object.receiveShadow = shape.receiveShadow;
    const geometry = this.#geometry!.value;
    if (shape.batch && geometry !== undefined && source !== undefined) {
      const drawn = this.object.material as Material;
      const slotKey = `${geometry.uuid}|${drawn.uuid}|${shape.castShadow}|${shape.receiveShadow}`;
      if (slotKey !== this.#slotKey) {
        this.#slot?.release();
        this.#slotKey = slotKey;
        this.#slot = ctx.batches.slot(this.object, geometry, drawn,
          { castShadow: shape.castShadow, receiveShadow: shape.receiveShadow });
      }
      this.#slot!.row = row;
      // The batch draws it: this mesh stays in the scene as the instance's anchor, on no layer the cameras draw.
      this.object.layers.disableAll();
    } else {
      this.#dropSlot();
    }
  }

  #dropSlot(): void {
    if (this.#slot === undefined) return;
    this.#slot.release();
    this.#slot = undefined;
    this.#slotKey = '';
    this.object.layers.set(0);
  }

  #dropFallback(): void {
    if (this.#fallback !== undefined) this.#store.release(this.#fallback);
    this.#fallback = undefined;
  }

  #release(): void {
    this.#dropSlot();
    this.#swap.release();
    if (this.#geometry !== undefined) this.#store.release(this.#geometry);
    if (this.#material !== undefined) this.#store.release(this.#material);
    this.#geometry = this.#material = undefined;
    this.#dropFallback();
  }

  /** True while a batch draws this shape (E16). */
  get batched(): boolean {
    return this.#slot !== undefined;
  }

  dispose(): void {
    this.#release();
  }
}

/** The view for `Shape`, with `ArtSurface` when the entity has one. */
export const shapeView: ViewType = {
  name: 'shape',
  needs: [Shape],
  create: (ctx) => new ShapeView(ctx),
  assetsOf(components, content) {
    const shape = loadData(Shape.schema, components['Shape'] as Partial, 'Shape');
    const surface = components['ArtSurface'] === undefined
      ? undefined : loadData(ArtSurface.schema, components['ArtSurface'] as Partial, 'ArtSurface');
    const keys = keysFor(shape, surface, content);
    return [keys.geometry, keys.material];
  },
};

