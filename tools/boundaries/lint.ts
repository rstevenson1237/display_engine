// The boundary lint. It checks two things in TypeScript source:
//
// 1. Layers (docs/PLAN.md section 5.1): a file imports only from its own layer or a layer above it, simulation code
//    imports only simulation code, and kits do not reach into each other.
// 2. Simulation rules (docs/design/E1-E2-data-contract.md section 4.11): simulation code uses no clocks, timers,
//    browser objects or Math.random, takes only the maths classes from three.js, and keeps no module-level `let`/`var`.
//
// The lint works on file text, so tests can feed it files that do not exist on disk.

import ts from 'typescript';
import path from 'node:path';
import {
  BANNED_GLOBALS, BANNED_MATH, BANNED_METHODS, ENGINE_AREAS, KITS, LAYERS, SAME_MATHS_FILES, SIM_EXCEPTIONS, THREE_MATHS, type Area, type Layer,
} from './config.ts';

export interface SourceFile {
  /** Path from the repository root, with forward slashes. */
  path: string;
  text: string;
}

export interface Violation {
  path: string;
  line: number;
  column: number;
  rule: 'unknown-module' | 'layer' | 'sim-imports-client' | 'kit-to-kit' | 'cross-package' | 'sim-global'
    | 'sim-three' | 'sim-module-state' | 'sim-maths';
  message: string;
}

/** Where a file sits: its layer, whether simulation rules apply, and which module or game owns it. */
export interface Place extends Area {
  /** `engine:<module>` for engine code, `game:<name>` for an example game. */
  owner: string;
  /** The package root the file belongs to, such as `packages/engine` or `examples/smoke`. */
  packageRoot: string;
}

const ENGINE_SRC = 'packages/engine/src/';
const KIT_SET = new Set<string>(KITS);

/** Finds where a repository path sits, or returns undefined when the lint does not cover it. */
export function placeOf(repoPath: string): Place | undefined | 'unknown' {
  if (repoPath.startsWith(ENGINE_SRC)) {
    const rest = repoPath.slice(ENGINE_SRC.length);
    const [module = '', second] = rest.split('/');
    if (!rest.includes('/')) return 'unknown'; // a file straight in src/ belongs to no module
    if (KIT_SET.has(module)) {
      return { layer: 'kit', sim: second === 'sim', owner: `engine:${module}`, packageRoot: 'packages/engine' };
    }
    let best: string | undefined;
    for (const prefix of Object.keys(ENGINE_AREAS)) {
      if (rest.startsWith(prefix) && (best === undefined || prefix.length > best.length)) best = prefix;
    }
    if (best === undefined) return 'unknown';
    const area = ENGINE_AREAS[best]!;
    return { ...area, owner: `engine:${module}`, packageRoot: 'packages/engine' };
  }
  const game = /^examples\/([^/]+)\/src\/(.*)$/.exec(repoPath);
  if (game) {
    const sim = game[2]!.split('/').slice(0, -1).includes('sim');
    return { layer: 'game', sim, owner: `game:${game[1]}`, packageRoot: `examples/${game[1]}` };
  }
  // The scaffold's starter game (E17) follows the same rules as the example games.
  const starter = /^packages\/create-game\/template\/src\/(.*)$/.exec(repoPath);
  if (starter) {
    const sim = starter[1]!.split('/').slice(0, -1).includes('sim');
    return { layer: 'game', sim, owner: 'game:starter', packageRoot: 'packages/create-game/template' };
  }
  return undefined;
}

/** Turns an import specifier into the repository path it points at, when it points into linted code. */
export function resolveSpecifier(fromPath: string, specifier: string): string | undefined {
  if (specifier.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), specifier));
  const engine = /^display-engine\/(.+)$/.exec(specifier);
  if (engine) {
    const target = engine[1]!;
    // An entry point such as `display-engine/core` means the module's index file.
    return target.includes('/') ? `${ENGINE_SRC}${target}` : `${ENGINE_SRC}${target}/index.ts`;
  }
  return undefined;
}

const isTestFile = (p: string): boolean => /\.(test|bench|spec)\.ts$/.test(p);
const layerIndex = (l: Layer): number => LAYERS.indexOf(l);

export function lintFile(file: SourceFile): Violation[] {
  const place = placeOf(file.path);
  if (place === undefined) return [];
  const sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const out: Violation[] = [];
  const report = (node: ts.Node, rule: Violation['rule'], message: string): void => {
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    out.push({ path: file.path, line: line + 1, column: character + 1, rule, message });
  };

  if (place === 'unknown') {
    report(sf, 'unknown-module',
      'this folder is not a known engine module: add it to tools/boundaries/config.ts with its layer first');
    return out;
  }

  const simRules = place.sim && !isTestFile(file.path);
  const sameMathsFile = SAME_MATHS_FILES.has(file.path);
  const excepted = new Set(SIM_EXCEPTIONS[file.path]?.names);

  // Imports and re-exports.
  const checkSpecifier = (node: ts.Node, specifier: string, clause?: ts.ImportClause): void => {
    if (specifier === 'three' || specifier.startsWith('three/')) {
      if (simRules) checkThreeImport(node, specifier, clause, report);
      return;
    }
    const target = resolveSpecifier(file.path, specifier);
    if (target === undefined) return;
    const targetPlace = placeOf(target);
    if (specifier.startsWith('.') && !target.startsWith(`${place.packageRoot}/`)) {
      report(node, 'cross-package',
        `"${specifier}" reaches into another package: import it through its package name, such as display-engine/core`);
      return;
    }
    if (targetPlace === undefined || targetPlace === 'unknown') return; // the target file reports its own problem
    if (layerIndex(targetPlace.layer) > layerIndex(place.layer)) {
      report(node, 'layer',
        `${place.layer} code may not import ${targetPlace.layer} code ("${specifier}"): a layer imports only from itself or the layers above it (docs/PLAN.md 5.1)`);
      return;
    }
    if (place.sim && !targetPlace.sim) {
      report(node, 'sim-imports-client',
        `simulation code may not import client code ("${specifier}"): move the shared part into a simulation module or a sim/ folder`);
      return;
    }
    const fromKit = place.owner.replace('engine:', ''), toKit = targetPlace.owner.replace('engine:', '');
    if (place.layer === 'kit' && targetPlace.layer === 'kit' && fromKit !== toKit && toKit !== 'kit-common') {
      report(node, 'kit-to-kit',
        `${fromKit} may not import ${toKit}: kits share code only through kit-common, and only once a second kit needs it`);
    }
  };

  // Names declared anywhere in the file. A banned global that the file declares itself is a local, not the global.
  const declared = new Set<string>();
  const collect = (node: ts.Node): void => {
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isFunctionDeclaration(node)
      || ts.isClassDeclaration(node) || ts.isImportSpecifier(node) || ts.isNamespaceImport(node)
      || ts.isImportClause(node) || ts.isBindingElement(node)) && node.name && ts.isIdentifier(node.name)) {
      declared.add(node.name.text);
    }
    ts.forEachChild(node, collect);
  };
  if (simRules) collect(sf);

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      checkSpecifier(node, node.moduleSpecifier.text, node.importClause);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      checkSpecifier(node, node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteral(arg)) checkSpecifier(node, arg.text);
    }

    if (simRules) {
      if (ts.isIdentifier(node) && isFreeReference(node) && !declared.has(node.text) && !excepted.has(node.text)) {
        const why = BANNED_GLOBALS[node.text];
        if (why !== undefined && Object.hasOwn(BANNED_GLOBALS, node.text)) {
          report(node, 'sim-global', `simulation code may not use ${node.text}: ${why}`);
        }
      }
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Math'
        && !declared.has('Math') && Object.hasOwn(BANNED_MATH, node.name.text)
        && !(sameMathsFile && node.name.text !== 'random') && !excepted.has(node.name.text)) {
        report(node, node.name.text === 'random' ? 'sim-global' : 'sim-maths',
          `simulation code may not use Math.${node.name.text}: ${BANNED_MATH[node.name.text]}`);
      }
      if (!sameMathsFile && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && Object.hasOwn(BANNED_METHODS, node.expression.name.text)) {
        const name = node.expression.name.text;
        report(node.expression.name, 'sim-maths', `simulation code may not call .${name}(): three.js uses Math.sin or`
          + ` Math.atan2 inside, which Node and browsers round differently. Use ${BANNED_METHODS[name]} from display-engine/core`);
      }
      if (!sameMathsFile && ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken
        || node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken)) {
        report(node.operatorToken, 'sim-maths', 'simulation code may not use **: Node and browsers may round powers'
          + ' differently. Multiply instead (x * x)');
      }
      if (ts.isVariableStatement(node) && node.parent === sf
        && (node.declarationList.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) !== ts.NodeFlags.Const) {
        report(node, 'sim-module-state',
          'simulation code may not keep module-level let or var: state outside the world is missed by save and restore');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

export function lintFiles(files: SourceFile[]): Violation[] {
  return files.flatMap(lintFile);
}

/** True when an identifier is a reference to a value by name, not a property name, key or declaration name. */
function isFreeReference(id: ts.Identifier): boolean {
  const p = id.parent;
  if (ts.isPropertyAccessExpression(p) && p.name === id) return false;
  if (ts.isQualifiedName(p) && p.right === id) return false;
  if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isPropertySignature(p)
    || ts.isMethodDeclaration(p) || ts.isMethodSignature(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p)
    || ts.isEnumMember(p)) && p.name === id) return false;
  if ((ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isFunctionDeclaration(p) || ts.isClassDeclaration(p)
    || ts.isBindingElement(p) || ts.isImportSpecifier(p) || ts.isExportSpecifier(p) || ts.isLabeledStatement(p)
    || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p) || ts.isTypeParameterDeclaration(p))
    && (p as { name?: ts.Node }).name === id) return false;
  // Names used only as types, such as `x: Document`, are not run-time uses.
  if (ts.isTypeReferenceNode(p) || ts.isExpressionWithTypeArguments(p) && ts.isHeritageClause(p.parent)
    && p.parent.token === ts.SyntaxKind.ImplementsKeyword) return false;
  if (ts.isTypeQueryNode(p)) return false; // `typeof window` in a type names no value at run time
  return true;
}

function checkThreeImport(
  node: ts.Node, specifier: string, clause: ts.ImportClause | undefined,
  report: (node: ts.Node, rule: Violation['rule'], message: string) => void,
): void {
  if (specifier !== 'three') {
    report(node, 'sim-three', `simulation code may not import "${specifier}": take only the maths classes from "three"`);
    return;
  }
  if (!clause) {
    if (ts.isImportDeclaration(node)) report(node, 'sim-three', 'simulation code may not import "three" for its side effects');
    else report(node, 'sim-three', 'simulation code may not re-export or load "three" as a whole: import the maths classes by name');
    return;
  }
  if (clause.isTypeOnly) return;
  if (clause.name) report(clause.name, 'sim-three', 'simulation code may not take a default import from "three"');
  const bindings = clause.namedBindings;
  if (!bindings) return;
  if (ts.isNamespaceImport(bindings)) {
    report(bindings, 'sim-three',
      'simulation code may not import all of "three": import the maths classes by name, such as { Vector3 }');
    return;
  }
  for (const el of bindings.elements) {
    if (el.isTypeOnly) continue;
    const name = (el.propertyName ?? el.name).text;
    if (!THREE_MATHS.has(name)) {
      report(el, 'sim-three', `simulation code may not import ${name} from "three": only the maths classes run in Node`);
    }
  }
}
