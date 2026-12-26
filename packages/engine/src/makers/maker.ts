// Makers: plain functions that make an asset from its record and its look (docs/design/E27-asset-contracts.md section 2).

import { type DataOf, type Kind, type Plugin, type Schema } from '../core/index.ts';
import { type Content } from '../content/index.ts';
import { assetKey, lookFor, themeOf, type Look } from '../theme/index.ts';
import { type MadeModel, type MadePicture, type MadeSprite } from './types.ts';

interface MakerOf<Type extends string, Made, S extends Schema> {
  readonly type: Type;
  /** The kind of record that it makes an asset from. Its colours are `themeColor()` fields. */
  readonly kind: Kind<S>;
  /** Raise it when the same record and look give another result. */
  readonly version: number;
  /** Makes one asset from its record and the part of the theme that the record names. */
  make(record: Readonly<DataOf<S>>, look: Look): Made;
}

export type ModelMaker<S extends Schema = any> = MakerOf<'model', MadeModel, S>;
export type PictureMaker<S extends Schema = any> = MakerOf<'picture', MadePicture, S>;
export interface SpriteMaker<S extends Schema = any> extends MakerOf<'sprite', MadeSprite, S> {
  /** The `pack` record that its sprites go in, which says how many pixels make a metre. */
  readonly pack: string;
}
export type Maker = ModelMaker | SpriteMaker | PictureMaker;

type Given<M> = Omit<M, 'type'>;

export const defineModelMaker = <S extends Schema>(maker: Given<ModelMaker<S>>): ModelMaker<S> => ({ type: 'model', ...maker });
export const defineSpriteMaker = <S extends Schema>(maker: Given<SpriteMaker<S>>): SpriteMaker<S> => ({ type: 'sprite', ...maker });
export const definePictureMaker = <S extends Schema>(maker: Given<PictureMaker<S>>): PictureMaker<S> => ({ type: 'picture', ...maker });

/** Registers the makers' kinds. The content commands and the Vite plugin do this for `makers` in `content.config.ts`. */
export function makersPlugin(makers: readonly Maker[]): Plugin {
  return { name: 'makers', kinds: [...new Set(makers.map((m) => m.kind))] };
}

/** One record of one maker. */
export interface AssetSource<M extends Maker = Maker> {
  maker: M;
  /** The record's id. */
  record: string;
  /** The asset's id: the record's, or `<kind>/<record>` for a picture. */
  id: string;
  data: Readonly<DataOf<Schema>>;
  look: Look;
  /** Changes when the record, its look or the maker's version does. */
  key: string;
}

/** Every asset that the makers make from a game's content, in the makers' order and then by id. */
export function assetSources<M extends Maker>(makers: readonly M[], content: Content): AssetSource<M>[] {
  const theme = themeOf(content);
  return makers.flatMap((maker) => content.ids(maker.kind).map((record) => {
    const data = content.get(maker.kind, record) as Readonly<DataOf<Schema>>;
    const look = lookFor(maker.kind.schema as Schema, data, theme);
    return {
      maker, record, id: maker.type === 'picture' ? `${maker.kind.name}/${record}` : record, data, look,
      key: assetKey(maker.kind as Kind<Schema>, data, look, maker.version),
    };
  }));
}
