/** Where everything in the snow stands, and what happens when. Numbers only, so it can be tested without 3D. x goes to the right, z towards us. */
import { clamp, during, ease, noise, through, win } from '../film/math.ts';
import { BACK, T } from './script.ts';

/** How high the snow lies: wide, soft hills, and flat where the tracks are. */
export function high(x: number, z: number) {
  const flat = clamp(1.25 - Math.abs(z + 0.4) / 9);
  return (noise(x / 13 + 3, z / 11 + 8) - 0.5) * 2.4 * (1 - flat * 0.9) + (noise(x / 4.5 + 40, z / 5 + 11) - 0.5) * 0.24 + Math.max(0, -z - 9) * 0.075;
}

/** One print for each step. `turn` is the way it looks: 0 is to the right, and up it goes away from us. */
export interface Print { readonly x: number; readonly z: number; readonly turn: number; readonly left: boolean; /** when it is pressed into the snow */ readonly at: number }
const row = (spots: readonly (readonly [x: number, z: number, turn: number])[], from: number, every: number) => spots.map(([x, z, turn], i): Print => ({ x, z, turn, left: i % 2 === 1, at: from + i * every }));
/** The marked way of the flow. */
export const NIGHT = row([[0, 0.2, 0.07], [3.9, -0.5, -0.05], [7.8, 0.3, 0.03], [11.7, 1.7, -0.3], [15.6, 0, 0.42]], T.first, T.every);
/** The open field of the app, on the evening before: they go where they like. */
export const EVENING = row([[-25.4, -1.6, -0.5], [-21.4, 1, -0.35], [-16.7, -0.6, 0.8], [-13.4, -2.4, 0.1], [-9.6, 0.4, -0.7]], T.plays, T.each);
/** A pole stands behind each print of the marked way. The last one is the way that the flow did not take. */
export const POLES = [...NIGHT.map(({ x, z }) => [x - 0.2, z - 1.9] as const), [12.6, -4.6] as const];
export interface Place { readonly x: number; readonly z: number; readonly turn: number }
export const SLED: Place = { x: 19.6, z: -0.7, turn: -0.3 };
export const MIA: Place = { x: 23, z: 0.7, turn: -0.4 };
/** The app: a screen that stands in the field. */
export const SCREEN: Place = { x: -17.6, z: -6.6, turn: 0.1 };

/** How deep a print is, 0..1. The wind covers those of the night, until the record brings them back. */
export function depth(one: Print, i: number, night: boolean, t: number) {
  const there = ease.out(win(one.at, one.at + 0.35, t));
  if (!night) return Math.max(there, 0);
  return there * (1 - ease.inOut(win(T.wind + i * 0.12, T.wind + 1.3 + i * 0.12, t)) + ease.inOut(win(T.title + 0.1 + i * 0.22, T.title + 1 + i * 0.22, t)));
}
/** When the helper is over each track on the way back. */
export const REACHED = { night: BACK.night.map((_, i) => T.back + 1.4 + i * T.step), evening: [T.agent + 0.9, T.person + 0.5] } as const;
/** How much light is in a print, 0..1. Once it is lit, it stays so. */
export function light(i: number, night: boolean, t: number) {
  const n = (night ? BACK.night : BACK.evening).findIndex((one) => one === i);
  return n < 0 ? 0 : ease.inOut(win(0, 0.7, t - (night ? REACHED.night : REACHED.evening)[n]!));
}

/** Where the helper floats: `[when, x, height, z]`. It comes when somebody has to find out. */
const over = (when: number, { x, z }: Print, stays = 1.1): readonly (readonly number[])[] => [[when - 0.15, x + 2.25, 1.55, z + 0.9], [when + stays, x + 2.2, 1.55, z + 0.9]];
const HELPER: readonly (readonly number[])[] = [
  [T.wind + 0.2, 27, 9, -9], [T.guess, 14.6, 2.9, -0.6], [T.guess + 1.5, 13.2, 2.9, 0.4], [T.guess + 3, 16.2, 2.9, 0.2], [T.title + 0.6, 17, 3, -1.4], [T.back, 17, 3, -1.4],
  ...BACK.night.flatMap((n, i) => over(REACHED.night[i]!, NIGHT[n]!, i === 3 ? 4 : 1.1)),
  [T.app + 0.3, -1, 3, -1], [T.plays, -6, 3.6, -3], [T.agent - 0.2, -8.6, 3.4, -2.6],
  ...over(REACHED.evening[0]!, EVENING[3]!, 1.6), ...over(REACHED.evening[1]!, EVENING[1]!, 1.6),
  [T.dawn, -19.2, 1.55, 1.9], [T.dawn + 3.2, 16.9, 1.8, 3],
];
export const helperAt = (t: number) => ({ x: through(HELPER, t, 1), y: through(HELPER, t, 2), z: through(HELPER, t, 3), there: win(T.wind + 0.2, T.wind + 0.3, t) });
/** How much it looks at a print, 0..1. */
export const looksAt = (t: number) => Math.max(...[...REACHED.night, ...REACHED.evening].map((at) => during(t, at - 0.5, at + 1.6, 0.4)));
