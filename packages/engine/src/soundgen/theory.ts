/** Keys, scales, chords and degrees, in semitones. */
import type { ScaleName } from './types.ts';

/** Semitones above the key's note. */
export const SCALES: Readonly<Record<ScaleName, readonly number[]>> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  'harmonic-minor': [0, 2, 3, 5, 7, 8, 11],
  'minor-pentatonic': [0, 3, 5, 7, 10],
  'major-pentatonic': [0, 2, 4, 7, 9],
};
/** The scale that places the chords: a five-note scale takes the seven-note one it is part of. */
const chordScale = (s: ScaleName) => SCALES[s === 'minor-pentatonic' ? 'minor' : s === 'major-pentatonic' ? 'major' : s];

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Semitones of a key's note above C (`F#` 6, `Bb` 10); undefined when it is not one. */
export function tonicOf(key: string): number | undefined {
  const m = /^([A-G])([#b]?)$/.exec(key);
  return m ? (LETTERS[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? 11 : 0)) % 12 : undefined;
}

const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
export interface Chord { degree: number; minor: boolean }
/** `i VI iv v` as degrees (0 to 6) and whether each is minor; undefined when it cannot be read. */
export function chordsOf(text: string): Chord[] | undefined {
  const out = text.split(' ').filter(Boolean).map(w => ({ degree: NUMERALS.indexOf(w.toUpperCase()), minor: w === w.toLowerCase(), mixed: w !== w.toLowerCase() && w !== w.toUpperCase() }));
  return out.length && out.every(c => c.degree >= 0 && !c.mixed) ? out.map(({ degree, minor }) => ({ degree, minor })) : undefined;
}
/** A chord's three notes as MIDI numbers, its lowest in `octave` (C to B). */
export function chordNotes(c: Chord, tonic: number, scale: ScaleName, octave: number): number[] {
  const root = 12 * (octave + 1) + ((tonic + chordScale(scale)[c.degree]!) % 12);
  return [root, root + (c.minor ? 3 : 4), root + 7];
}

/** `1 3 5 . 8` as degrees from 1, 0 for a rest; undefined when it cannot be read. */
export function degreesOf(text: string): number[] | undefined {
  const out = text.split(' ').filter(Boolean).map(w => (w === '.' ? 0 : /^\d{1,2}$/.test(w) && +w >= 1 && +w <= 22 ? +w : -1));
  return out.length && out.every(d => d >= 0) ? out : undefined;
}
/** The MIDI number of a degree (from 1), counted up the scale from the key's note in `octave`. */
export function degreeNote(degree: number, tonic: number, scale: ScaleName, octave: number): number {
  const s = SCALES[scale], d = degree - 1;
  return 12 * (octave + 1) + tonic + 12 * Math.floor(d / s.length) + s[d % s.length]!;
}
