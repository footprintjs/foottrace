/** The sky and the light of a picture: one quiet colour at a time, as wood has them. The night is that of the film: grey snow, and warm light on it. Numbers only. */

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
export const NIGHT = world('#0b0b12', '#4d4038', '#fff0d6', '#7b82a0', 1);
export const css = (one: Rgb) => `rgb(${one.map((part) => Math.round(part * 255)).join(' ')})`;
