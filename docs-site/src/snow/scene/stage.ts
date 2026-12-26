/** What the figures and things in the snow share. The pictures of the pages and the clock are made of them. */
import { Group, type Object3D } from 'three';
import { box, lamp, put, solid, words, type V } from '../../film/look.ts';
import { ease, win } from '../../film/math.ts';

/** Draws one part as it is at `t`. `clock` goes on for what moves by itself. */
export type Act = (t: number, clock: number) => void;

/** Shows a thing from one moment to another: it comes, and goes. */
export const pop = (t: number, from: number, to = Infinity) => ease.back(win(from, from + 0.5, t)) * (1 - ease.inOut(win(to - 0.3, to, t)));
export const size = (one: Object3D, much: number) => {
  one.visible = much > 0.01;
  one.scale.setScalar(Math.max(0.001, much));
};

/** Breaks a sentence into lines of about the same length. */
export function lines(text: string, most = 16): string[] {
  const rows = Math.ceil(text.length / most);
  const out = [''];
  for (const word of text.split(' ')) {
    const last = out.at(-1)!;
    if (last && (last.length + word.length / 2 > text.length / rows)) out.push(word);
    else out[out.length - 1] = last ? `${last} ${word}` : word;
  }
  return out;
}

const INK = '#16204a';
interface Line { readonly text: string; readonly small?: boolean; readonly color?: string }
interface Look { readonly high?: number; readonly dark?: boolean; readonly tail?: number; readonly left?: boolean }
/** A small board with words on it, one line under the other. Its lower edge is at the height of the group. With a `tail` it is something somebody says. */
export function board(to: Object3D, lines: readonly (string | Line)[], at: V, { high = 0.5, dark = false, tail, left = false }: Look = {}): Group & { readonly tall: number } {
  const one = put(to, new Group(), at) as Group & { tall: number };
  const all = lines.map((line): Line => (typeof line === 'string' ? { text: line } : line));
  const rows = all.map(({ small }) => (small ? 0.62 : 1) * high);
  const tall = rows.reduce((sum, row) => sum + row * 1.34, 0) + high * 0.7;
  let y = tall - high * 0.35;
  const made = all.map(({ text, small, color }, i) => {
    const middle = y - rows[i]! * 0.67;
    y -= rows[i]! * 1.34;
    return words(one, text, rows[i]!, [0, middle, 0.09], { color: color ?? (dark ? '#e8eeff' : INK), weight: small ? 600 : 700, mono: !!small, from: left ? 'left' : 'middle' });
  });
  const wide = Math.max(...made.map((word) => word.wide)) + high * 1.2;
  if (left) for (const word of made) word.position.x = -wide / 2 + high * 0.6;
  const card = lamp(dark ? '#101a49' : '#f6eedb', dark ? 0.25 : 0.66);
  solid(one, box(wide, tall, 0.14, high * 0.42), card, [0, tall / 2, 0]);
  if (tail !== undefined) solid(one, box(0.42, 0.42, 0.1, 0.04), card, [tail, 0.02, -0.01]).rotation.z = Math.PI / 4;
  one.tall = tall;
  return one;
}
