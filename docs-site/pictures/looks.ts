/**
 * The two looks of the pictures, as the two worlds of the site. What goes back in time is an old photograph as blue as the night, in which only
 * a lit track has a colour. What asks "why did this happen?" is a detective film in black and white, and what the question found is green.
 */
import { clamp, lerp } from '../src/film/math.ts';
import { world } from '../src/snow/worlds.ts';

export const NOIR = world('#020203', '#08090b', '#dfe6f2', '#565b66', 0, 0.021);
/** The same night in a street, where the mist is lit by many windows. */
export const MIST = world('#020203', '#343943', '#dfe6f2', '#5a606c', 0, 0.0135);
/** The light in a print, instead of amber: at the edge of the snow around it, on its floor and on its walls, and in the air. */
export const GREEN = { edge: [0.02, 0.72, 0.3], floor: [0.01, 0.5, 0.2], wall: [0.34, 1.5, 0.78], air: '#17c26b', much: 0.34 } as const;

/** Goes over each point of a picture. `to` says what becomes of a point: how light it is, its colours, how far it is from the middle, and its grain. The grain is the same each time, so that two steps of a picture differ only in what happened. */
function print(from: HTMLCanvasElement, to: (light: number, colours: readonly number[], far: number, grain: number) => readonly number[]): HTMLCanvasElement {
  const { width, height } = from;
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const pen = canvas.getContext('2d')!;
  pen.drawImage(from, 0, 0);
  const all = pen.getImageData(0, 0, width, height);
  const { data } = all;
  let seed = 7;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const [x, y] = [((i / 4) % width) / width - 0.5, Math.floor(i / 4 / width) / height - 0.5];
    seed = (seed * 16807) % 2147483647;
    to((0.3 * r + 0.59 * g + 0.11 * b) / 255, [r, g, b], x * x + y * y, seed / 2147483647 - 0.5).forEach((colour, n) => { data[i + n] = colour; });
  }
  pen.putImageData(all, 0, 0);
  return canvas;
}
/** Black and white: more black in the dark, more white in the light, and darker to the corners. */
export const developed = (from: HTMLCanvasElement): HTMLCanvasElement => print(from, (light, [r = 0, g = 0, b = 0], far, grain) => {
  const grey = Math.min(1, light ** 1.7 * 1.72 * (1 - 0.95 * far)) * 246 + grain * 9;
  const green = clamp((g - Math.max(r, b) - 6) / 34);
  return [r, g * 1.06, b].map((colour) => lerp(grey, colour, green));
});
/** Blue as the night over the old city: deep blue in the dark, cream in the light. Only what gives light keeps its colour. */
const [DARK, MIDDLE, CREAM] = [[10, 18, 38], [104, 120, 158], [255, 246, 230]] as const;
export const aged = (from: HTMLCanvasElement): HTMLCanvasElement => print(from, (light, colours, far, grain) => {
  const [r = 0, , b = 0] = colours;
  const tone = clamp(light ** 1.6 * 1.75 * (1 - 1.15 * far) + grain * 0.03);
  const warm = clamp((r - b - 62) / 70);
  return colours.map((colour, n) => lerp(tone < 0.5 ? lerp(DARK[n]!, MIDDLE[n]!, tone * 2) : lerp(MIDDLE[n]!, CREAM[n]!, tone * 2 - 1), colour, warm));
});
