/**
 * Seeded random numbers.
 *
 * The whole game draws its randomness from here, so the same seed always gives the
 * same match, the same season and the same save. The generator is mulberry32: a tiny,
 * fast 32-bit generator whose entire state is one number. Because the state is a plain
 * object ({ s }), a paused match can be copied, saved, or sent to a Web Worker and
 * resumed exactly where it stopped.
 */

export interface Rng {
  s: number;
}

export function createRng(seed: number): Rng {
  return { s: seed >>> 0 || 0x9e3779b9 };
}

/** Uniform number in [0, 1). */
export function next(r: Rng): number {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** True with probability p. */
export function chance(r: Rng, p: number): boolean {
  return next(r) < p;
}

/** Whole number between min and max, both included. */
export function int(r: Rng, min: number, max: number): number {
  return min + Math.floor(next(r) * (max - min + 1));
}

/** Uniform number between min and max. */
export function range(r: Rng, min: number, max: number): number {
  return min + next(r) * (max - min);
}

export function pick<T>(r: Rng, items: readonly T[]): T {
  return items[Math.floor(next(r) * items.length)];
}

/** Index chosen with probability proportional to its weight. Returns -1 if every weight is 0. */
export function weightedIndex(r: Rng, weights: readonly number[]): number {
  let total = 0;
  for (const w of weights) total += w > 0 ? w : 0;
  if (total <= 0) return -1;
  let roll = next(r) * total;
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i] > 0 ? weights[i] : 0;
    if (roll < w) return i;
    roll -= w;
  }
  return weights.length - 1;
}

/** Normally distributed number (Box-Muller). */
export function normal(r: Rng, mean = 0, sd = 1): number {
  const u = 1 - next(r);
  const v = next(r);
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Turn any mix of strings and numbers into a 32-bit seed (FNV-1a hash). */
export function hashSeed(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  const text = parts.join("|");
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
