// Content errors (data contract 5.7): one line each, `file:line:column CODE message`, with the nearest known name.

/** The closed list of error codes. */
export type ErrorCode =
  | 'E-SYNTAX' | 'E-UNKNOWN-KIND' | 'E-UNKNOWN-NODE' | 'E-UNKNOWN-PROP' | 'E-UNKNOWN-FIELD' | 'E-TYPE' | 'E-ARITY'
  | 'E-EXTRA-ARG' | 'E-NOT-PROP' | 'E-DUPLICATE' | 'E-ID' | 'E-MISSING-REF' | 'E-CYCLE' | 'E-UNKNOWN-EVENT'
  | 'E-UNKNOWN-ACTION' | 'E-FILTER' | 'E-MISSING-FILE' | 'E-VALUE';

/** A place in a content file. Lines and columns count from 1. */
export interface Place {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

/** One mistake in a content file. */
export interface ContentError extends Place {
  readonly code: ErrorCode;
  readonly message: string;
}

/** A problem that does not stop the build, such as a text missing from a second language. */
export interface ContentWarning extends Place {
  readonly message: string;
}

/** The most errors one run collects before it stops looking (data contract 5.6). */
export const MAX_ERRORS = 50;

/** Collects errors and warnings for one compile. */
export class Report {
  readonly errors: ContentError[] = [];
  readonly warnings: ContentWarning[] = [];

  error(at: Place, code: ErrorCode, message: string): void {
    if (this.errors.length < MAX_ERRORS) this.errors.push({ file: at.file, line: at.line, column: at.column, code, message });
  }

  warn(at: Place, message: string): void {
    this.warnings.push({ file: at.file, line: at.line, column: at.column, message });
  }

  get full(): boolean {
    return this.errors.length >= MAX_ERRORS;
  }
}

/** An error as one line: `content/prefabs/warden.kdl:4:12 E-UNKNOWN-PROP unknown property ...`. */
export function formatError(e: ContentError): string {
  return `${e.file}:${e.line}:${e.column} ${e.code} ${e.message}`;
}

/** A warning as one line: `file:line:column warning message`. */
export function formatWarning(w: ContentWarning): string {
  return `${w.file}:${w.line}:${w.column} warning ${w.message}`;
}

/** The number of single-letter edits that turn `a` into `b`. */
export function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length]!;
}

/** The known name nearest to `name`, if one is within three edits. */
export function nearest(name: string, known: Iterable<string>): string | undefined {
  let best: string | undefined;
  let bestDistance = 4;
  for (const k of known) {
    const d = editDistance(name, k);
    if (d < bestDistance) { best = k; bestDistance = d; }
  }
  return best;
}

/** ` Did you mean "x"?` when a near name exists, then ` Known: a, b.` */
export function suggest(name: string, known: readonly string[], listKnown = true): string {
  const near = nearest(name, known);
  const mean = near === undefined ? '' : ` Did you mean "${near}"?`;
  const list = listKnown && known.length > 0 ? ` Known: ${known.join(', ')}.` : '';
  return mean + list;
}
