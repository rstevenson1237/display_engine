// What the checks of every contract share (docs/design/E28-first-person-contract.md section 3): the shape of a check, and
// short ways to fail one in the words of its rule.

import { wrapAngle } from '../core/index.ts';

/** One check of a contract, for modules of the shape `M`. */
export interface ContractCheck<M> {
  /** The rule in the contract's SKILL.md it tests, such as `S2`. */
  rule: string;
  name: string;
  /** Throws, or rejects, with what the module got wrong. */
  run(module: M): Promise<void>;
}

/** Ticks a second in the checks. */
export const RATE = 60;

/** Fails the check with the rule in words. */
export function must(holds: boolean, rule: string): asserts holds {
  if (!holds) throw new Error(rule);
}

/** Fails the check unless `value` is within `slack` of `wanted`. */
export function near(value: number, wanted: number, slack: number, what: string): void {
  must(Math.abs(value - wanted) <= slack, `${what}: expected ${round(wanted)} (within ${slack}), got ${round(value)}`);
}

/** The same for angles, which wrap round. */
export function nearAngle(value: number, wanted: number, slack: number, what: string): void {
  must(Math.abs(wrapAngle(value - wanted)) <= slack, `${what}: expected a heading of ${round(wanted)} (within ${slack}), got ${round(value)}`);
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Runs `play` with `Math.sin` and its like rounding differently in the last digits, as another browser may, and with the
 * clock and `Math.random` stopped. A module that uses none of them plays the same.
 */
export function roundMathsDifferently<T>(play: () => T): T {
  const names = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'log', 'pow', 'hypot', 'cbrt'] as const;
  const maths = Math as unknown as Record<string, (...a: number[]) => number>;
  const kept = new Map<string, (...a: number[]) => number>(names.map((n) => [n, maths[n]!]));
  const random = Math.random, now = Date.now;
  try {
    // The standard fixes atan2 where an argument is 0 or infinite, so every browser agrees there and `sameAtan2` uses it.
    const fixed = (n: string, a: number[]): boolean => n === 'atan2' && a.some((x) => x === 0 || !Number.isFinite(x));
    for (const n of names) maths[n] = (...a) => kept.get(n)!(...a) * (fixed(n, a) ? 1 : 1 + 1e-12);
    Math.random = () => 0.5;
    Date.now = () => 0;
    return play();
  } finally {
    for (const n of names) maths[n] = kept.get(n)!;
    Math.random = random;
    Date.now = now;
  }
}
