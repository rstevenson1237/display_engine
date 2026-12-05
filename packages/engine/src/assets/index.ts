// display-engine/assets: loading, holder counts, level groups and placeholders (docs/design/E3-render-and-art.md 7).

export {
  AssetStore, AssetGroup, createAssetStore, type Handle, type Loaded, type Loader, type AssetStats,
  type AssetStoreOptions,
} from './store.ts';
export { registerPlaceholder, placeholderMesh } from './placeholder.ts';
