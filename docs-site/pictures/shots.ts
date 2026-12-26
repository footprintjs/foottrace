/**
 * The pictures of the pages: small scenes in the snow. Each one has steps. Step 0 is how it begins, and the
 * page lets one step after the other appear. The numbers are places: x goes to the right, z towards us.
 */
import type { Object3D } from 'three';
import type { Words } from '../src/shots/words.ts';
import { high, type Print } from '../src/snow/plan.ts';
import { ground, prints, snow } from '../src/snow/scene/snow.ts';
import { board, size, type Act } from '../src/snow/scene/stage.ts';
import { card, pole, poles, screen, sled, theSled } from '../src/snow/scene/things.ts';
import { T } from '../src/snow/script.ts';
import { NIGHT, type World } from '../src/snow/worlds.ts';
import { GREEN, NOIR } from './looks.ts';

export interface Shot {
  readonly size: readonly [wide: number, high: number];
  /** Its sky and its light. With `NOIR` it is black and white, for the features that ask why. The others are old photographs (looks.ts). */
  readonly world: World;
  /** The place it looks at (x, height, z), how far away it is, how high above the ground and how far around to the right (in degrees). */
  readonly eye: readonly [x: number, up: number, z: number, far: number, high: number, around: number];
  readonly steps: number;
  /** Puts the things there. Returns what shows a step. */
  readonly build: (to: Object3D, words: Words) => (step: number) => void;
}
/** Prints in a row: every other one is a left boot. */
const row = (spots: readonly (readonly [x: number, z: number, turn: number])[]): Print[] => spots.map(([x, z, turn], i) => ({ x, z, turn, left: i % 2 === 1, at: 0 }));
/** A pole with a sign that can turn into a card. */
const signed = (to: Object3D, { x, z }: Print, name: string, says?: string) => {
  const one = pole(to, x - 0.2, z - 1.9);
  const sign = board(one, [name], [0, 1.5, 0.14], { high: 0.42, dark: true });
  const paper = says ? card(one, says, name) : undefined;
  return (told: boolean) => {
    size(sign, told && paper ? 0 : 1);
    if (paper) size(paper, told ? 1 : 0);
  };
};
const first = (says: string) => says.split('. ')[0]!.replace(/\.?$/, '.');

/** A long picture: each step of it is one moment of its clock (T). */
const long = (parts: (to: Object3D, words: Words) => readonly Act[], moments: readonly number[]): Pick<Shot, 'steps' | 'build'> => ({
  steps: moments.length,
  build: (to, words) => {
    const all = parts(to, words);
    return (step) => all.forEach((act) => act(moments[step]!, 0));
  },
});

export const SHOTS: Readonly<Record<string, Shot>> = {
  // ---- The two ways, and the way back in each of them.
  marked: { size: [1320, 880], world: NIGHT, eye: [9.6, 0, -2.6, 32, 38, 0], ...long((to, words) => [snow(to), poles(to, words), sled(to)], [0.6, 2, 3.1, 4.3, 5.4, 7.6]) },
  'marked-why': { size: [1320, 880], world: NOIR, eye: [9.6, 0, -2.6, 32, 38, 0], ...long((to, words) => [snow(to, GREEN), poles(to, words), sled(to)], [7.6, T.back + 2.8, T.back + 5, T.back + 7.4, T.back + 9.6]) },
  open: { size: [1320, 880], world: NIGHT, eye: [-17.2, 0.4, -4.6, 28.4, 35, 0], ...long((to, words) => [snow(to), poles(to, words), screen(to, words)], [T.plays - 0.05, T.plays + 0.7, T.plays + 1.45, T.plays + 2.2, T.plays + 2.95, T.plays + 4.6]) },
  'open-why': { size: [1320, 880], world: NOIR, eye: [-17.2, 0.4, -4.6, 28.4, 35, 0], ...long((to, words) => [snow(to, GREEN), poles(to, words), screen(to, words)], [T.plays + 4.6, T.agent + 2.2, T.person + 2]) },
  // ---- One print from near.
  one: {
    size: [1320, 1010], world: NIGHT, eye: [0.1, 0, -0.35, 8.6, 46, 14], steps: 2,
    build: (to) => {
      ground(to);
      const set = prints(to, row([[0, 0, 0.5]]));
      return (step) => set(0, 1, step ? 0.8 : 0);
    },
  },
  // ---- What foottrace can do.
  why: {
    size: [1290, 860], world: NOIR, eye: [6.9, 0.5, -1.2, 25, 36, 0], steps: 5,
    build: (to, { night }) => {
      ground(to);
      const all = row([[0, 0.3, 0.07], [4.4, -0.5, -0.05], [9, 0.4, 0.06], [13.6, -0.3, -0.1]]);
      const set = prints(to, all, GREEN);
      const signs = all.map((one, i) => signed(to, one, night[i]!.name, first(night[i]!.says!)));
      return (step) => all.forEach((_, i) => { const told = i >= all.length - step; set(i, 1, told ? 1 : 0); signs[i]!(told); });
    },
  },
  moment: {
    size: [960, 640], world: NIGHT, eye: [6, 0.6, -0.9, 21.6, 37, 0], steps: 6,
    build: (to, { night }) => {
      ground(to);
      const all = row([[0, 0.5, 0.07], [3, -0.4, -0.05], [6, 0.5, 0.06], [9, -0.4, -0.05], [12, 0.5, 0.1]]);
      const set = prints(to, all);
      const signs = all.map(({ x, z }, i) => board(pole(to, x - 0.2, z - 1.9), [night[i]!.name], [0, 1.5, 0.14], { high: 0.62 }));
      return (step) => all.forEach((_, i) => { set(i, 1, i === step - 1 ? 1 : 0); size(signs[i]!, i === step - 1 ? 1 : 0); });
    },
  },
  forward: {
    size: [960, 640], world: NOIR, eye: [4.6, 1, -0.8, 19, 33, 0], steps: 4,
    build: (to, { night, sled: chosen, loaded }) => {
      ground(to);
      const all = row([[0, 0.5, 0.05], [4.4, -0.2, 0.12]]);
      const set = prints(to, all, GREEN);
      const cards = [[['sled:', chosen], 3], [['loaded:', loaded], 4]] as const;
      const papers = all.map(({ x, z }, i) => board(pole(to, x - 0.2, z - 1.9), [...cards[i]![0], { text: night[cards[i]![1]]!.name, small: true, color: '#8a4b00' }], [0, 1.4, 0.14], { high: 0.46 }));
      const parcel = theSled(to, { x: 9, z: -0.3, turn: -0.3 }, chosen.toUpperCase());
      return (step) => {
        all.forEach((_, i) => { set(i, 1, step > i ? 1 : 0); size(papers[i]!, step > i ? 1.12 : 0); });
        parcel.visible = step > 2;
      };
    },
  },
  ends: {
    size: [960, 640], world: NOIR, eye: [0.7, 0.7, -0.5, 20.8, 33, 0], steps: 4,
    build: (to, { night, mark }) => {
      ground(to);
      const all = row([[2.2, 0.4, 0.05], [6.2, -0.3, -0.06]]);
      const set = prints(to, all, GREEN);
      const signs = all.map((one, i) => signed(to, one, night[i]!.name, first(night[i]!.says!)));
      const edge = board(to, mark.split(' — ').map((text) => ({ text, small: true, color: '#ffc247' })), [-3.2, high(-3.2, 0.4) + 0.05, 0.9], { high: 0.64, dark: true });
      edge.rotation.x = -0.3;
      return (step) => {
        all.forEach((_, i) => { const told = step > 1 - i; set(i, 1, told ? 1 : 0); signs[i]!(told); });
        size(edge, step > 2 ? 1 : 0);
      };
    },
  },
  dies: {
    size: [960, 640], world: NIGHT, eye: [5.8, 0.6, -0.8, 21.4, 36, 0], steps: 6,
    build: (to, { killed }) => {
      ground(to);
      const all = row([[0, 0.5, 0.07], [3, -0.4, -0.05], [6, 0.5, 0.06]]);
      const set = prints(to, all);
      for (const { x, z } of all) pole(to, x - 0.2, z - 1.9);
      const [stands, last] = [pole(to, 8.8, -2.3), pole(to, 11.8, -1.4)];
      const fell = pole(to, 8.1, 0.2);
      fell.rotation.set(0, 0.35, -1.5);
      const sign = board(pole(to, 8.8, -2.3), [killed], [0, 1.5, 0.14], { high: 0.6, dark: true });
      return (step) => {
        all.forEach((_, i) => set(i, step > i ? 1 : 0, step > 4 ? 1 : 0));
        stands.visible = step < 4;
        fell.visible = sign.parent!.visible = step > 3;
        last.visible = true;
      };
    },
  },
  secret: {
    size: [960, 640], world: NIGHT, eye: [2.6, 1.3, -0.4, 14.4, 29, 0], steps: 4,
    build: (to, { secret }) => {
      ground(to);
      const all = row([[4.6, 0.3, 0.12]]);
      const set = prints(to, all);
      const real = board(pole(to, 0, -1.4), [secret.inProgram, { text: 'in the program', small: true, color: '#e6c9a0' }], [0, 1.3, 0.14], { high: 0.6, dark: true });
      const kept = board(pole(to, 4.8, -1.6), [secret.inRecord, { text: 'in the record', small: true, color: '#8a4b00' }], [0, 1.3, 0.14], { high: 0.6 });
      return (step) => {
        size(real, step > 0 ? 1 : 0);
        set(0, step > 1 ? 1 : 0, step > 2 ? 1 : 0);
        size(kept, step > 2 ? 1 : 0);
      };
    },
  },
  plain: {
    size: [1290, 860], world: NIGHT, eye: [3.5, 1.9, -0.4, 16.9, 25, 0], steps: 3,
    build: (to, { commit }) => {
      ground(to);
      const all = row([[-0.6, 0.9, 0.3]]);
      const set = prints(to, all);
      const sheet = board(to, commit.map((text) => ({ text: text.replaceAll('  ', '\u00a0\u00a0'), small: true })), [5.2, high(5.2, -1.6) + 0.3, -1.6], { high: 0.62, left: true });
      sheet.rotation.set(-0.2, -0.12, 0);
      return (step) => {
        set(0, 1, step > 0 ? 1 : 0);
        size(sheet, step > 1 ? 1 : 0);
      };
    },
  },
};
