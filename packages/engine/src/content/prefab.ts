// Prefab bodies (data contract 5.3): component nodes, `use`, `without` and `child`, and flattening `use`.

import { type Node } from '@bgotink/kdl';
import { kebab, type Component, type Registry } from '../core/index.ts';
import { decodeFields, placeOf, type DecodeContext } from './decode.ts';
import { suggest, type Place, type Report } from './errors.ts';
import { type ComponentsRecord, type PrefabRecord, type ChildRecord } from './kinds.ts';
import { mergeComponents } from './store.ts';

/** A prefab body as written, before `use` is applied. */
export interface RawBody {
  use: { id: string; at: Place }[];
  without: { component: string; at: Place }[];
  components: ComponentsRecord;
  children: { name: string; body: RawBody; at: Place }[];
}

export const PREFAB_SPECIAL = ['use', 'without', 'child'];

/** Component types by KDL node name. */
export function componentsByNode(registry: Registry): Map<string, Component> {
  return new Map(registry.components.map((c) => [kebab(c.name), c]));
}

/**
 * Decodes one component node into partial data, checking it appears once. Returns false when the node names no
 * component, so the caller can report it with its own list of known nodes.
 */
export function decodeComponentNode(
  node: Node, byNode: Map<string, Component>, into: ComponentsRecord, ctx: DecodeContext, owner: string,
): boolean {
  const name = node.getName();
  const component = byNode.get(name);
  if (component === undefined) return false;
  if (into[component.name] !== undefined) {
    ctx.report.error(placeOf(ctx.file, node), 'E-DUPLICATE', `${name} appears twice in ${owner}`);
    return true;
  }
  into[component.name] = decodeFields(node, component.schema, component.args, 0, ctx, name);
  return true;
}

/** Reads a prefab body. `owner` names it in messages, such as `prefab "warden"`. */
export function decodeBody(node: Node, registry: Registry, ctx: DecodeContext, owner: string): RawBody {
  const byNode = componentsByNode(registry);
  const body: RawBody = { use: [], without: [], components: {}, children: [] };
  const childNames = new Set<string>();
  for (const child of node.children?.nodes ?? []) {
    const name = child.getName();
    const at = placeOf(ctx.file, child);
    if (name === 'use' || name === 'without') {
      if (child.hasProperties() || child.hasChildren()) {
        ctx.report.error(at, 'E-TYPE', `${name} takes only prefab names as arguments`);
      }
      for (const entry of child.getArgumentEntries()) {
        const v = entry.getValue();
        const place = placeOf(ctx.file, entry);
        if (typeof v !== 'string') {
          ctx.report.error(place, 'E-TYPE', `${name} takes names, found ${String(v)}`);
        } else if (name === 'use') {
          body.use.push({ id: v, at: place });
          ctx.ref('prefab', v, place);
        } else if (!byNode.has(v)) {
          ctx.report.error(place, 'E-UNKNOWN-NODE', `without names "${v}", which is no component.${suggest(v, [...byNode.keys()])}`);
        } else {
          body.without.push({ component: byNode.get(v)!.name, at: place });
        }
      }
      continue;
    }
    if (name === 'child') {
      const childName = child.getArgument(0);
      if (typeof childName !== 'string') {
        ctx.report.error(at, 'E-TYPE', 'child needs a name as its first argument: child "lamp" { … }');
        continue;
      }
      if (childNames.has(childName)) {
        ctx.report.error(at, 'E-DUPLICATE', `child "${childName}" appears twice in ${owner}`);
        continue;
      }
      childNames.add(childName);
      body.children.push({ name: childName, body: decodeBody(child, registry, ctx, `child "${childName}"`), at });
      continue;
    }
    if (!decodeComponentNode(child, byNode, body.components, ctx, owner)) {
      ctx.report.error(at, 'E-UNKNOWN-NODE',
        `unknown node "${name}" in ${owner}: it is no component.${suggest(name, [...PREFAB_SPECIAL, ...byNode.keys()], false)}`);
    }
  }
  return body;
}

/**
 * Applies `use` and `without` to every prefab, lowest priority first: each prefab in `use` in order, then the
 * prefab's own nodes. A cycle is reported once, at the `use` that closes it.
 */
export function flattenPrefabs(raw: ReadonlyMap<string, { body: RawBody; at: Place }>, report: Report):
Map<string, PrefabRecord> {
  const done = new Map<string, PrefabRecord>();
  const visiting: string[] = [];

  const flattenBody = (body: RawBody): PrefabRecord => {
    let components: ComponentsRecord = {};
    const children = new Map<string, ChildRecord>();
    for (const u of body.use) {
      if (visiting.includes(u.id)) {
        const loop = [...visiting.slice(visiting.indexOf(u.id)), u.id].map((id) => `"${id}"`).join(' uses ');
        report.error(u.at, 'E-CYCLE', `prefabs use each other in a loop: ${loop}`);
        continue;
      }
      const base = flatten(u.id);
      if (base === undefined) continue; // reported as a missing reference
      components = mergeComponents(components, base.components);
      for (const c of base.children) children.set(c.name, c);
    }
    for (const w of body.without) delete components[w.component];
    components = mergeComponents(components, body.components);
    for (const c of body.children) children.set(c.name, { name: c.name, ...flattenBody(c.body) });
    return { components, children: [...children.values()] };
  };

  const flatten = (id: string): PrefabRecord | undefined => {
    const known = done.get(id);
    if (known !== undefined) return known;
    const entry = raw.get(id);
    if (entry === undefined) return undefined;
    visiting.push(id);
    const record = flattenBody(entry.body);
    visiting.pop();
    done.set(id, record);
    return record;
  };

  for (const id of [...raw.keys()].sort()) flatten(id);
  return done;
}
