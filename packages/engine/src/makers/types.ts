// What a maker gives for each type of asset, as plain data (docs/design/E27-asset-contracts.md section 2). Metres, y up, models face +z.
// A colour is 0xRRGGBB.

/** Red, green, blue and alpha for each pixel, row by row from the top left. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

// ---------------------------------------------------------------------------------------------------------------
// Models

/** How a part of a model takes light. */
export interface Surface {
  /** 0 is a mirror, 1 is chalk. Default 1. */
  rough?: number;
  /** 0 is not metal, 1 is. Default 0. */
  metal?: number;
  /** A colour that it shines with, whatever the light. */
  glow?: number;
  /** Show the triangles from behind too, for a cape or a leaf. Default false. */
  bothSides?: boolean;
}

/** Vertices that follow several bones. `weights` holds one number for each bone, vertex by vertex. Each vertex's add up to 1. */
export interface Skin {
  bones: readonly string[];
  weights: ArrayLike<number>;
}

/** A piece of a model, in the model's own metres as it stands at rest. */
export interface ModelPart {
  /** x, y and z of each vertex. */
  positions: ArrayLike<number>;
  /** Three vertices for each triangle, anticlockwise as seen from outside. */
  triangles: ArrayLike<number>;
  /** One direction of length 1 for each vertex, for a rounded look. Left out, every triangle is flat. */
  normals?: ArrayLike<number>;
  /** One colour for the part, or one for each vertex. */
  color: number | ArrayLike<number>;
  /** A name in `surfaces`. Left out, it is rough and not metal. */
  surface?: string;
  /** The bone that the whole part follows. A model with bones needs this or `skin`. */
  bone?: string;
  skin?: Skin;
}

export interface Bone {
  name: string;
  /** A bone that comes before this one in the list. Left out, it hangs from the model. */
  parent?: string;
  /** Where it turns, in the model's own metres at rest. No bone is turned at rest. */
  at: readonly [number, number, number];
}

/** How one bone moves in a clip. Between two keys it goes straight from one to the other, and outside them it holds. */
export interface Track {
  bone: string;
  /** `turn`: x, y, z and w of a quaternion of length 1. `move`: metres from where the bone rests, in its parent's directions. */
  what: 'turn' | 'move';
  /** Seconds, rising, from 0 to the clip's length. */
  times: ArrayLike<number>;
  values: ArrayLike<number>;
}

export interface Clip {
  /** Seconds. */
  duration: number;
  loop: boolean;
  tracks: readonly Track[];
}

/** A named place where a game puts something, such as a sword in a hand. */
export interface Socket {
  /** The bone that it follows. */
  bone?: string;
  /** In the model's own metres at rest. */
  at: readonly [number, number, number];
}

export interface MadeModel {
  parts: readonly ModelPart[];
  /** Each surface is drawn at once, so each one costs the game a draw call. */
  surfaces?: Readonly<Record<string, Surface>>;
  bones?: readonly Bone[];
  /** By state: `idle`, `walk`, `attack`, `hurt`. */
  clips?: Readonly<Record<string, Clip>>;
  sockets?: Readonly<Record<string, Socket>>;
}

// ---------------------------------------------------------------------------------------------------------------
// Sprites

export interface SpriteState {
  loop: boolean;
  /** Milliseconds that each frame shows. */
  durations: readonly number[];
  /** For each facing, for each of `durations`: red, green, blue and alpha of every pixel, row by row from the top left. */
  frames: readonly (readonly (Uint8ClampedArray | Uint8Array)[])[];
}

export interface MadeSprite {
  /** The size of every frame, in pixels. */
  width: number;
  height: number;
  /** The pixel that stands on the entity's place: between the feet. */
  anchor: readonly [number, number];
  /** Compass names: `s` is towards the viewer and `e` to the right. A side that is missing is shown as the mirror of the other. */
  facings: readonly string[];
  /** By state: `idle`, `walk`, `attack`, `hurt`. */
  states: Readonly<Record<string, SpriteState>>;
}

// ---------------------------------------------------------------------------------------------------------------
// Pictures

export interface MadePicture {
  /** By name, such as an expression. A picture with one view calls it `default`. */
  views: Readonly<Record<string, Pixels>>;
  /** Places in the picture that a game or a check asks for, such as `eyes`: x and y in pixels, the same in every view. */
  points?: Readonly<Record<string, readonly [number, number]>>;
}
