// Small behaviour trees (docs/design/E10-navigation-and-ai.md section 3.3). A tree is code; `defineBehaviour`
// returns the system that runs it, from the root, every tick, for every entity whose `behaviour` names it.

import { defineComponent, defineSystem, t, type Entity, type Stage, type System, type World } from '../core/index.ts';

export type Status = 'success' | 'failure' | 'running';

/** Which tree runs this entity, and the last leaf that ran with its status. */
export const Behaviour = defineComponent('Behaviour', {
  tree: t.str(),
  leaf: t.str().state(),
  status: t.oneOf('success', 'failure', 'running').state(),
}, { args: ['tree'] });

export interface LeafContext {
  readonly world: World;
  readonly entity: Entity;
  readonly dt: number;
}

export interface BehaviourNode {
  readonly kind: 'sequence' | 'selector' | 'invert' | 'condition' | 'action';
  readonly name: string;
  readonly children: readonly BehaviourNode[];
  readonly run?: (c: LeafContext) => Status | boolean;
}

/** Runs children in order until one does not succeed. */
export function sequence(...children: BehaviourNode[]): BehaviourNode {
  return { kind: 'sequence', name: 'sequence', children };
}

/** Runs children in order until one does not fail. */
export function selector(...children: BehaviourNode[]): BehaviourNode {
  return { kind: 'selector', name: 'selector', children };
}

/** Turns success into failure and failure into success. */
export function invert(child: BehaviourNode): BehaviourNode {
  return { kind: 'invert', name: 'invert', children: [child] };
}

/** A test: true succeeds, false fails. */
export function condition(name: string, test: (c: LeafContext) => boolean): BehaviourNode {
  return { kind: 'condition', name, children: [], run: test };
}

/** Does something and says how it went. */
export function action(name: string, run: (c: LeafContext) => Status): BehaviourNode {
  return { kind: 'action', name, children: [], run };
}

interface Trace { leaf: string; status: Status }

function tick(node: BehaviourNode, c: LeafContext, trace: Trace): Status {
  switch (node.kind) {
    case 'sequence':
      for (const child of node.children) {
        const s = tick(child, c, trace);
        if (s !== 'success') return s;
      }
      return 'success';
    case 'selector':
      for (const child of node.children) {
        const s = tick(child, c, trace);
        if (s !== 'failure') return s;
      }
      return 'failure';
    case 'invert': {
      const s = tick(node.children[0]!, c, trace);
      return s === 'running' ? s : s === 'success' ? 'failure' : 'success';
    }
    default: {
      const r = node.run!(c);
      const s: Status = r === true ? 'success' : r === false ? 'failure' : r;
      if (node.kind === 'action') { trace.leaf = node.name; trace.status = s; }
      return s;
    }
  }
}

/** Returns the system `behaviour:<name>` that runs a tree. List it in a plugin's systems. */
export function defineBehaviour(name: string, root: BehaviourNode,
  options: { stage?: Stage; after?: string[]; before?: string[] } = {}): System {
  return defineSystem({
    name: `behaviour:${name}`,
    stage: options.stage ?? 'before',
    ...(options.after === undefined ? {} : { after: options.after }),
    ...(options.before === undefined ? {} : { before: options.before }),
    run(world, dt) {
      for (const entity of world.query(Behaviour)) {
        const b = world.get(entity, Behaviour)!;
        if (b.tree !== name) continue;
        const trace: Trace = { leaf: '', status: 'failure' };
        const status = tick(root, { world, entity, dt }, trace);
        b.leaf = trace.leaf;
        b.status = trace.leaf === '' ? status : trace.status;
      }
    },
  });
}
