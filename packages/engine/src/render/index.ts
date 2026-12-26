// display-engine/render: the browser host, views, greybox shapes, lights, display profiles, quality, context recovery
// and debug lines (docs/design/E3-render-and-art.md sections 5 and 6).

export {
  createEngine, type Engine, type EngineOptions, type EngineStats, type ClientPlugin, type ClientPart, type AssetEnv,
} from './engine.ts';
export { ViewSet, type View, type ViewType, type ViewContext, type FrameInfo } from './views.ts';
export { Blender } from './blend.ts';
export { animationTime, ClipClock } from './anim.ts';
export { bufferSize, type BufferSize, type DisplaySettings, type QualitySettings } from './display.ts';
export { buildForm, buildGeometry, geometryKey, greyboxLoaders, shapeView } from './greybox.ts';
export { lightView, EnvironmentView, type ShadowSwitch } from './lights.ts';
export { DebugLines } from './debug.ts';
export { CameraDirector, type ControlSource, type UseOptions } from './rigs/director.ts';
export {
  startRig, stepRig, blendPose, headingOf, forwardOf, rightOf, pose, copyPose, noInput,
  type CameraPose, type TargetPose, type RigInput, type RigState, type RigSettings, type Probe,
} from './rigs/rigs.ts';
export { Shake, noise, type ShakeSettings } from './rigs/shake.ts';
export { Batches, type BatchSlot, type BatchOptions } from './batch.ts';
export { Palettes, INSTANCED, PALETTE_KEYS, PALETTE_ROWS } from './palette.ts';
export { PaletteSwap } from './greybox.ts';
export { StandIns, STAND_IN_HEADINGS, type StandIn } from './stand-in.ts';
