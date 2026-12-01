// Asset ids for the fixture art in public/assets, copied from the `artgen export` output of image_tools'
// billboard-crawler example (see public/assets/README.md). From phase E3, `npm run art:sync` writes files like this.

const base: string = import.meta.env.BASE_URL;

export const Packs = {
  main: `${base}assets/main/pack.json`,
} as const;

export const Models = {
  warden: `${base}assets/models/warden.rigged.glb`,
} as const;

export const Assets = {
  ghoul: { id: 'ghoul', pack: 'main', kind: 'creature', states: ['idle', 'walk'], facings: ['s', 'sw', 'w', 'nw', 'n', 'ne', 'e', 'se'], variants: ['base'], anchors: ['head'] },
  linoleum: { id: 'linoleum', pack: 'main', kind: 'tile', states: ['idle'], facings: ['s'], variants: ['base'], anchors: [] },
  'ward-wall': { id: 'ward-wall', pack: 'main', kind: 'texture', states: ['idle'], facings: ['s'], variants: ['base'], anchors: [] },
} as const;
