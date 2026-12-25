// The part of artgen's settlement maps that tile maps need: the file format, its layout and its colours. Drawing, generating and
// editing settlements stay in image_tools (docs/design/E24-maps-and-sound.md section 3).
export * from './spec.ts';
export { layoutSettlement, type SettlementLayout } from './layout.ts';
export { PALETTES, roofTone } from './theme.ts';
