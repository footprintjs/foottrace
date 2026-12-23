/** Small helpers for time and place. A film is worked out from one number: its time in seconds. */
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far x is through the window [a, b], held to 0..1. */
export const win = (a: number, b: number, x: number) => (x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a));
/** 0 before `from`, 1 while it lasts, and 0 again after `until`. It takes `soft` seconds to come and to go. */
export const during = (t: number, from: number, until: number, soft = 0.6) => win(from, from + soft, t) * (1 - win(until - soft, until, t));
export const ease = {
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => t * t * t * (t * (t * 6 - 15) + 10),
  /** A little too far, and back. */
  back: (t: number) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2,
};
/** From a list of moments `[when, ...values]`, one value now, softly from each to the next. */
export function through(keys: readonly (readonly number[])[], at: number, which = 1): number {
  const n = keys.findIndex(([when]) => when! > at);
  if (n === 0) return keys[0]![which]!;
  if (n < 0) return keys.at(-1)![which]!;
  const [a, b] = [keys[n - 1]!, keys[n]!];
  return lerp(a[which]!, b[which]!, ease.inOut(win(a[0]!, b[0]!, at)));
}
/** A seeded random source, so every visit draws the same film. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (x: number, y: number) => rng(Math.imul(x, 73856093) ^ Math.imul(y, 19349663))();
/** Smooth hills between 0 and 1. */
export function noise(x: number, y: number) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [ease.inOut(x - i), ease.inOut(y - j)];
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
