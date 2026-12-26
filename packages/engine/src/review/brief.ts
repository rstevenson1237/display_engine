// An asset against its brief (docs/design/E26-review-page.md section 3): what a `brief` record asks for, and what the asset lacks.

import { loadData, type DataOf, type SaveValue } from '../core/index.ts';
import { type CompiledContent } from '../content/index.ts';
import { BriefKind } from '../scene/index.ts';
import { type AssetType } from './approvals.ts';

export type Brief = DataOf<typeof BriefKind.schema>;

/** How far an asset's height may be from its brief's, as a share of it. */
const HEIGHT_SLACK = 0.1;

/** What a brief can be held against. */
export interface Briefed { type: AssetType; id: string; states?: string[]; height?: number }

/** Every brief, by `<type> <asset id>`. */
export function briefsOf(content: Pick<CompiledContent, 'kinds'>): Map<string, Brief> {
  const out = new Map<string, Brief>();
  for (const [id, json] of Object.entries(content.kinds[BriefKind.name] ?? {})) {
    const brief = loadData(BriefKind.schema, json as Record<string, SaveValue>, `brief ${id}`);
    out.set(`${brief.of} ${brief.asset === '' ? id : brief.asset}`, brief);
  }
  return out;
}

/** What an asset lacks that its brief asks for: a line for each. */
export function briefProblems(brief: Brief, asset: Briefed): string[] {
  const out: string[] = [];
  const lacks = asset.states === undefined ? [] : brief.states.filter((s) => !asset.states!.includes(s));
  if (lacks.length > 0) out.push(`has no ${lacks.length === 1 ? 'state' : 'states'} ${lacks.join(', ')}`);
  if (brief.height > 0 && asset.height !== undefined && Math.abs(asset.height - brief.height) > brief.height * HEIGHT_SLACK) {
    out.push(`is ${Number(asset.height.toFixed(3))} m high, and the brief says ${brief.height} m`);
  }
  return out;
}

/** What `content:check` says about a game's briefs. */
export function briefWarnings(content: Pick<CompiledContent, 'kinds'>, assets: readonly Briefed[]): string[] {
  const known = new Map(assets.map((a) => [`${a.type} ${a.id}`, a]));
  return [...briefsOf(content)].flatMap(([name, brief]) => {
    const asset = known.get(name);
    if (asset === undefined) return [`the brief for ${name} is about an asset that is not there yet`];
    return briefProblems(brief, asset).map((p) => `${name} ${p}`);
  });
}
