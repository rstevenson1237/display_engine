/**
 * The hex icons: what each kind of hex looks like (a fill and one to four small ink drawings) and, for the kinds the
 * generator can choose, the ground each one stands for (`fits`, read by `hexes.ts`). Ids, names, colours and drawings are
 * those of osr-vtt (https://github.com/rstevenson1237/osr-vtt), so a hex named here is the same hex there;
 * `deep-water` and `beach` are added for ground this generator makes and osr-vtt has no hex for.
 */
import type { Terrain } from './spec.ts';

/** Terrains that count as one in a fit: `sea` any water, `grassy` grass and scrub, `dry` scrub and desert, `open` ground without trees or rock. */
export const GROUND_GROUPS = {
  sea: ['deep', 'water'], grassy: ['grass', 'scrub'], dry: ['scrub', 'desert'], open: ['grass', 'scrub', 'desert', 'sand', 'marsh'],
} as const satisfies Record<string, readonly Terrain[]>;
export type GroundGroup = keyof typeof GROUND_GROUPS;

/** Ground a hex icon stands for: the shares of it (summing to 1) and the heights above water (0..1, default any) it is found at. */
export interface HexFit { ground: Partial<Record<Terrain | GroundGroup, number>>; height?: [number, number] }

export interface HexTile {
  name: string;
  fill: string;
  ink: string;
  /** One to four of {@link HEX_GLYPHS}. */
  glyphs: string[];
  /** The ground it is chosen for, the closest of several. None: only set by hand (a volcano, farmland, jungle). */
  fits?: HexFit[];
}

export const HEX_TILES: Record<string, HexTile> = {
  // Open
  plains: { name: 'Plains', fill: '#d8cf94', ink: '#2b2b2b', glyphs: ['tuft', 'tuft'], fits: [{ ground: { scrub: 1 }, height: [0, 0.4] }, { ground: { grass: 0.5, scrub: 0.5 }, height: [0, 0.4] }] },
  grassland: { name: 'Grassland', fill: '#9ecd70', ink: '#243616', glyphs: ['tuft', 'tuft', 'tuft'], fits: [{ ground: { grass: 1 }, height: [0, 0.4] }] },
  barren: { name: 'Barren', fill: '#a89a78', ink: '#2b2b2b', glyphs: ['stone', 'stone'], fits: [{ ground: { scrub: 0.5, desert: 0.5 }, height: [0.25, 0.5] }] },
  cultivatedfarmland: { name: 'Cultivated Farmland', fill: '#d6d185', ink: '#403417', glyphs: ['field'] },
  badlands: { name: 'Badlands', fill: '#a49a94', ink: '#2a2522', glyphs: ['mesa'], fits: [{ ground: { desert: 1 }, height: [0.45, 0.64] }] },
  brokenlands: { name: 'Brokenlands', fill: '#9a928d', ink: '#272321', glyphs: ['mesa', 'stone'], fits: [{ ground: { dry: 0.6, rock: 0.4 }, height: [0.5, 0.7] }] },
  // Woods
  forest: { name: 'Forest', fill: '#5fbc5c', ink: '#1e2c17', glyphs: ['tree', 'tree'], fits: [{ ground: { forest: 0.6, open: 0.4 }, height: [0, 0.3] }] },
  'forest-heavy': { name: 'Heavy Forest', fill: '#4bb847', ink: '#162310', glyphs: ['tree', 'tree', 'tree', 'tree'], fits: [{ ground: { forest: 1 }, height: [0, 0.3] }] },
  'forest-mixed': { name: 'Mixed Forest', fill: '#77b96a', ink: '#232c16', glyphs: ['tree', 'pine'], fits: [{ ground: { forest: 0.6, open: 0.4 }, height: [0.3, 0.42] }] },
  'forest-mixed-heavy': { name: 'Heavy Mixed Forest', fill: '#5fb04f', ink: '#1b2310', glyphs: ['tree', 'pine', 'tree', 'pine'], fits: [{ ground: { forest: 1 }, height: [0.3, 0.42] }] },
  'tree-deciduous': { name: 'Deciduous Trees', fill: '#5c8a4a', ink: '#f2f2f2', glyphs: ['tree'] },
  deadforest: { name: 'Dead Forest', fill: '#b3aba2', ink: '#312a25', glyphs: ['snag', 'snag'] },
  'forested-hills': { name: 'Forested Hills', fill: '#83c37f', ink: '#2f2d18', glyphs: ['hill', 'tree'], fits: [{ ground: { forest: 1 }, height: [0.42, 0.53] }, { ground: { forest: 0.6, open: 0.4 }, height: [0.42, 0.53] }] },
  'forested-mountain': { name: 'Forested Mountain', fill: '#95bd93', ink: '#372b1f', glyphs: ['peak', 'tree'] },
  'forested-mountains': { name: 'Forested Mountains', fill: '#7db27b', ink: '#32261b', glyphs: ['peak', 'peak', 'tree'] },
  'forest-mixed-hills': { name: 'Mixed Forest Hills', fill: '#93c68b', ink: '#303018', glyphs: ['hill', 'tree', 'pine'] },
  'forest-mixed-mountain': { name: 'Mixed Forest Mountain', fill: '#88b983', ink: '#35291d', glyphs: ['peak', 'tree', 'pine'] },
  'forest-mixed-mountains': { name: 'Mixed Forest Mountains', fill: '#6ead67', ink: '#2f2418', glyphs: ['peak', 'peak', 'tree', 'pine'] },
  // Evergreen
  evergreen: { name: 'Evergreen', fill: '#55af9d', ink: '#122b28', glyphs: ['pine', 'pine'] },
  'evergreen-heavy': { name: 'Heavy Evergreen', fill: '#53b29f', ink: '#0c221f', glyphs: ['pine', 'pine', 'pine', 'pine'] },
  'tree-evergreen': { name: 'Evergreen Trees', fill: '#2e5c38', ink: '#f2f2f2', glyphs: ['pine'] },
  'evergreen-hills': { name: 'Evergreen Hills', fill: '#6bb3a1', ink: '#142e29', glyphs: ['hill', 'pine'], fits: [{ ground: { forest: 1 }, height: [0.53, 0.66] }, { ground: { forest: 0.6, open: 0.4 }, height: [0.53, 0.66] }] },
  'evergreen-mountain': { name: 'Evergreen Mountain', fill: '#90bbb5', ink: '#372b20', glyphs: ['peak', 'pine'], fits: [{ ground: { forest: 0.55, rock: 0.45 }, height: [0.55, 0.75] }] },
  'evergreen-mountains': { name: 'Evergreen Mountains', fill: '#77aca5', ink: '#31261c', glyphs: ['peak', 'peak', 'pine'] },
  // Jungle
  jungle: { name: 'Jungle', fill: '#8ab536', ink: '#242b0d', glyphs: ['palm', 'palm'] },
  'jungle-heavy': { name: 'Heavy Jungle', fill: '#85af31', ink: '#1a2009', glyphs: ['palm', 'palm', 'palm', 'palm'] },
  'jungle-hills': { name: 'Jungle Hills', fill: '#96bb3e', ink: '#282e0f', glyphs: ['hill', 'palm'] },
  'jungle-mountain': { name: 'Jungle Mountain', fill: '#9bb663', ink: '#34291d', glyphs: ['peak', 'palm'] },
  'jungle-mountains': { name: 'Jungle Mountains', fill: '#8ba94c', ink: '#2e2419', glyphs: ['peak', 'peak', 'palm'] },
  // Wet
  'deep-water': { name: 'Deep Water', fill: '#4a93bf', ink: '#143a52', glyphs: ['wave', 'wave', 'wave'], fits: [{ ground: { deep: 1 } }] },
  water: { name: 'Water', fill: '#64b1d8', ink: '#1c4a66', glyphs: ['wave', 'wave'], fits: [{ ground: { water: 1 } }, { ground: { water: 0.5, deep: 0.5 } }] },
  marsh: { name: 'Marsh', fill: '#98c3ad', ink: '#1d3525', glyphs: ['reed', 'wave'], fits: [{ ground: { marsh: 1 } }, { ground: { marsh: 0.6, open: 0.4 } }] },
  swamp: { name: 'Swamp', fill: '#7ab8a1', ink: '#183024', glyphs: ['reed', 'tree', 'wave'], fits: [{ ground: { marsh: 0.55, forest: 0.45 } }] },
  reed: { name: 'Reeds', fill: '#8ea56a', ink: '#2b2b2b', glyphs: ['reed', 'reed', 'reed'] },
  reefs: { name: 'Reefs', fill: '#8cc9de', ink: '#153647', glyphs: ['stone', 'wave', 'stone'], fits: [{ ground: { sea: 0.7, rock: 0.3 } }] },
  // High
  hills: { name: 'Hills', fill: '#d3b769', ink: '#3b2816', glyphs: ['hill', 'hill'], fits: [{ ground: { grassy: 1 }, height: [0.4, 0.64] }] },
  mountain: { name: 'Mountain', fill: '#c79c57', ink: '#392314', glyphs: ['peak'], fits: [{ ground: { rock: 0.6, grassy: 0.4 }, height: [0.58, 0.74] }] },
  mountains: { name: 'Mountains', fill: '#c69a53', ink: '#392314', glyphs: ['peak', 'peak'], fits: [{ ground: { rock: 1 }, height: [0, 0.77] }] },
  'mountain-minor': { name: 'Mountains (Minor)', fill: '#a08f74', ink: '#2b2b2b', glyphs: ['peak', 'hill'], fits: [{ ground: { rock: 0.35, grassy: 0.65 }, height: [0.5, 0.68] }] },
  'mountain-major': { name: 'Mountains (Major)', fill: '#75757a', ink: '#f2f2f2', glyphs: ['peak', 'peak', 'peak'], fits: [{ ground: { rock: 1 }, height: [0.77, 1] }] },
  'mountain-snow': { name: 'Snow-capped Mountain', fill: '#c2aa8e', ink: '#212c3b', glyphs: ['snow'], fits: [{ ground: { rock: 0.55, snow: 0.45 }, height: [0.75, 1] }] },
  'mountains-snow': { name: 'Snow-capped Mountains', fill: '#bba081', ink: '#1d2734', glyphs: ['snow', 'snow'], fits: [{ ground: { snow: 1 }, height: [0.7, 1] }] },
  volcano: { name: 'Volcano', fill: '#c8966a', ink: '#411210', glyphs: ['volcano'] },
  'volcano-dormant': { name: 'Dormant Volcano', fill: '#c2a78e', ink: '#362821', glyphs: ['volcano', 'stone'] },
  snowfields: { name: 'Snowfields', fill: '#d9e3e8', ink: '#1e3448', glyphs: ['dot', 'dot', 'dot'], fits: [{ ground: { snow: 1 }, height: [0, 0.7] }] },
  // Dry
  beach: { name: 'Beach', fill: '#ecdca6', ink: '#5a4522', glyphs: ['dune', 'dot'], fits: [{ ground: { sand: 1 } }] },
  desert: { name: 'Desert', fill: '#e0ce85', ink: '#422d15', glyphs: ['dot', 'dot'], fits: [{ ground: { desert: 1 }, height: [0, 0.32] }] },
  dunes: { name: 'Sand Dunes', fill: '#d9c278', ink: '#3d2914', glyphs: ['dune', 'dune'], fits: [{ ground: { desert: 0.55, sand: 0.45 }, height: [0, 0.3] }] },
  'desert-rocky': { name: 'Rocky Desert', fill: '#c0955d', ink: '#362216', glyphs: ['dune', 'stone'], fits: [{ ground: { desert: 1 }, height: [0.32, 0.45] }] },
  cactus: { name: 'Cactus', fill: '#bebe74', ink: '#283319', glyphs: ['cactus', 'cactus'], fits: [{ ground: { scrub: 0.5, desert: 0.5 }, height: [0, 0.25] }] },
  'cactus-heavy': { name: 'Heavy Cactus', fill: '#b0b04f', ink: '#212a13', glyphs: ['cactus', 'cactus', 'cactus', 'cactus'] },
};

export const HEX_TILE_KINDS = Object.keys(HEX_TILES);

/** The drawings, as path data in a box about one unit wide centred on the origin, stroked in the hex's ink. */
export const HEX_GLYPHS: Record<string, string> = {
  tree: 'M0 .5V.15M.32 -.1A.32 .32 0 1 1 -.32 -.1A.32 .32 0 1 1 .32 -.1Z',
  pine: 'M0 .5V.3M-.3 .3L0 -.45L.3 .3ZM-.12 .05H.12',
  palm: 'M-.05 .5Q.08 .1 0 -.15M-.38 .05Q-.25 -.35 0 -.15Q.25 -.35 .38 .05M-.28 -.4Q-.05 -.42 0 -.15Q.05 -.42 .28 -.4',
  snag: 'M0 .5V-.45M0 .05L-.28 -.25M0 -.1L.25 -.35',
  hill: 'M-.5 .3Q0 -.6 .5 .3M.12 .05L.2 .28',
  peak: 'M-.5 .45L-.05 -.5L.45 .45M-.05 -.5L.08 -.05L-.03 .12L.12 .42',
  snow: 'M-.5 .45L-.05 -.5L.45 .45M-.05 -.5L.08 -.05L-.03 .12L.12 .42M-.24 -.08L-.12 .02L0 -.12L.16 -.08',
  volcano: 'M-.5 .45L-.15 -.25H.15L.5 .45M0 -.32Q-.2 -.45 0 -.6M.12 -.32Q.28 -.42 .16 -.55',
  mesa: 'M-.5 .35L-.32 -.15H.28L.5 .35M-.1 -.15L-.16 .2M.12 -.15L.18 .1',
  wave: 'M-.45 -.12Q-.22 -.34 0 -.12Q.22 .1 .45 -.12M-.45 .14Q-.22 -.08 0 .14Q.22 .36 .45 .14',
  reed: 'M0 .4V-.4M-.18 .4L-.26 -.15M.18 .4L.26 -.2M-.35 .4H.35',
  tuft: 'M0 .2V-.22M-.06 .2L-.24 -.1M.06 .2L.24 -.1',
  stone: 'M-.3 .2L-.2 -.1L.08 -.18L.28 .2Z',
  dune: 'M-.5 .15Q-.05 -.4 .2 .05Q.32 .2 .5 .15',
  dot: 'M-.2 0A.05 .05 0 1 1 -.3 0A.05 .05 0 1 1 -.2 0ZM.15 -.15A.05 .05 0 1 1 .05 -.15A.05 .05 0 1 1 .15 -.15ZM.25 .2A.05 .05 0 1 1 .15 .2A.05 .05 0 1 1 .25 .2Z',
  cactus: 'M0 .45V-.45M0 .15H-.24V-.12M0 0H.24V-.25',
  field: 'M-.55 -.4H.55V.4H-.55ZM0 -.4V.4M-.4 -.3V.3M-.27 -.3V.3M-.14 -.3V.3M.1 -.2H.45M.1 0H.45M.1 .2H.45',
};

/** Where one to four drawings stand in a hex, and their size, in units of the drawing radius. */
const SPOTS: [number, number][][] = [[[0, 0.05]], [[-0.34, 0.12], [0.34, -0.08]], [[-0.4, 0.18], [0.4, 0.18], [0, -0.34]], [[-0.42, 0.28], [0.3, 0.34], [-0.24, -0.34], [0.42, -0.26]]];
const SIZES = [0.95, 0.68, 0.58, 0.52];

/** A kind's drawings as SVG, centred on the origin of a hex with circumradius `R`. */
export function hexGlyphsSvg(kind: string, R: number, ink: string): string {
  const { glyphs } = HEX_TILES[kind]!, n = Math.min(glyphs.length, 4) - 1, r = R * 0.8, k = r * SIZES[n]!, f = (v: number) => +v.toFixed(3);
  return `<g fill="none" stroke="${ink}" stroke-width="${f(0.062 / SIZES[n]!)}" stroke-linecap="round" stroke-linejoin="round">${glyphs.slice(0, 4).map((g, i) => `<path transform="translate(${f(SPOTS[n]![i]![0] * r)} ${f(SPOTS[n]![i]![1] * r)}) scale(${f(k)})" d="${HEX_GLYPHS[g]!}"/>`).join('')}</g>`;
}
