/** The sky and the light of each part of the film: one quiet colour at a time. Numbers only. */
import { ease, win } from '../film/math.ts';
import { T } from './script.ts';

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Rgb;
export interface World {
  /** The sky above, and where it meets the snow. */
  readonly top: Rgb; readonly low: Rgb;
  /** The one light in the sky, and all that comes from around. */
  readonly sun: Rgb; readonly air: Rgb;
  /** 1 = by night, with stars and a moon. */
  readonly stars: number;
  /** How soon the distance goes into the haze. */
  readonly haze: number;
}
export const world = (top: string, low: string, sun: string, air: string, stars: number, haze = 0.011): World => ({ top: rgb(top), low: rgb(low), sun: rgb(sun), air: rgb(air), stars, haze });
const NIGHT = world('#060d33', '#17337f', '#8fb4ff', '#3a5fc4', 1);
const ASKED = world('#0d0c3a', '#2f2f86', '#a5aeff', '#4c55c0', 0.8);
const WIND = world('#231a45', '#5d4d8c', '#b7a6dc', '#7565ab', 0, 0.028);
const DUSK = world('#2a1552', '#b0506f', '#ffa07e', '#7b4bb0', 0.25);
const DAWN = world('#2c2a72', '#f2a07a', '#ffb98a', '#7d74c8', 0.1);
/** From when, how long it takes, and what it becomes. */
const PLACES: readonly (readonly [number, number, World])[] = [[T.asks - 0.4, 1.6, ASKED], [T.wind, 1.4, WIND], [T.title - 0.3, 1.6, NIGHT], [T.app - 0.2, 2, DUSK], [T.dawn, 2.6, DAWN]];

const mix = (a: Rgb, b: Rgb, u: number) => a.map((from, i) => from + (b[i]! - from) * u) as unknown as Rgb;
export function worldAt(t: number): World {
  let now = NIGHT;
  for (const [at, long, next] of PLACES) {
    const u = ease.inOut(win(at, at + long, t));
    if (u > 0) now = { top: mix(now.top, next.top, u), low: mix(now.low, next.low, u), sun: mix(now.sun, next.sun, u), air: mix(now.air, next.air, u), stars: now.stars + (next.stars - now.stars) * u, haze: now.haze + (next.haze - now.haze) * u };
  }
  return now;
}
export const css = (one: Rgb) => `rgb(${one.map((part) => Math.round(part * 255)).join(' ')})`;
