// display-engine/scene: the data that drawing reads (docs/design/E3-render-and-art.md section 4).

export {
  Shape, ArtModel, ArtSprite, ArtSurface, Animator, Light, Recolor, Hidden, setAnimation, SCENE_COMPONENTS,
} from './components.ts';
export {
  ModelKind, SpriteKind, PackKind, DisplayKind, QualityKind, RenderSettingsKind, PaletteKind, BudgetKind, BriefKind, ShapeFormKind,
  Environment, SCENE_KINDS,
} from './kinds.ts';
export {
  FirstPersonCameraKind, ThirdPersonCameraKind, StrategyCameraKind, TopDownCameraKind, IsometricCameraKind, FreeCameraKind,
  CameraSettingsKind, CameraShakeKind, RIG_KINDS, CAMERA_KINDS, type RigKind,
} from './cameras.ts';
export { scenePlugin } from './plugin.ts';
