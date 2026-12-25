/** The few things that stand in the snow: the poles of the marked way with their signs, the sled with the parcel, and the screen of the app. */
import { Group, type Object3D } from 'three';
import { ball, box, brick, fade, lamp, paint, put, ring, rod, solid, tube, weld, words } from '../../film/look.ts';
import { during, ease, win } from '../../film/math.ts';
import { EVENING, POLES, REACHED, SCREEN, SLED, high, type Place } from '../plan.ts';
import { BACK, T } from '../script.ts';
import type { Tale } from '../tale.ts';
import { board, lines, pop, size, type Act } from './stage.ts';

const [WOOD, WHITE, RED] = ['#8a5636', '#f2f6ff', '#d8483b'];
/** A card on a pole: what the record says at this track, and the name of the step. It leans back to face the eye. */
export const card = (to: Object3D, says: string, name: string) => board(to, [...lines(says), { text: name, small: true, color: '#8a4b00' }], [0, 1.5, 0.14], { high: 0.44 });
export function pole(to: Object3D, x: number, z: number) {
  const one = put(to, new Group(), [x, high(x, z), z]);
  one.rotation.set(-0.16, 0, 0.03 * Math.cos(x * 5));
  const wood = put(one, new Group());
  solid(wood, rod(0.075, 2.4, { fine: 12 }), paint(WOOD), [0, 1, 0]);
  weld(wood);
  return one;
}
/** On the marked way each pole has the name of its step. When its track is lit, the sign turns into the card. In the open field a pole comes only then. */
export function poles(to: Object3D, { night, evening, notTaken }: Tale): Act {
  const signs = POLES.map(([x, z], i) => {
    const one = pole(to, x, z);
    const { name, says } = night[i] ?? { name: notTaken };
    const sign = board(one, [name], [0, 1.5, 0.14], { high: 0.42, dark: true });
    const from = REACHED.night[BACK.night.findIndex((n) => n === i)] ?? Infinity;
    return { sign, says: says ? card(one, says.split('. ')[0]!.replace(/\.?$/, '.'), name) : undefined, from };
  });
  const later = BACK.evening.map((n, i) => {
    const { x, z } = EVENING[n]!;
    const one = pole(to, x - 0.2, z - 1.9);
    card(one, evening[n]!.says!, evening[n]!.name);
    return { one, from: REACHED.evening[i]! };
  });
  // who acted, written on the snow at each track of the app
  const by = evening.map(({ by: who }, i) => {
    const { x, z, at } = EVENING[i]!;
    const word = words(to, who!, 0.46, [x, high(x, z) + 0.3, z + 1.5], { color: '#ffffff' });
    word.rotation.x = -0.95;
    return { word, at };
  });
  return (t) => {
    for (const { word, at } of by) fade(word, during(t, at + 0.2, T.dawn, 0.5) * 0.92);
    for (const { sign, says, from } of signs) {
      size(sign, (1 - ease.inOut(win(from, from + 0.35, t))) * (1 - win(T.wind + 0.4, T.wind + 1.2, t) + ease.inOut(win(T.title + 0.2, T.title + 1, t))));
      if (says) size(says, pop(t, from + 0.3));
    }
    for (const { one, from } of later) size(one, pop(t, from + 0.1));
  };
}

/** A sled with a sign. Returns Mia's parcel, which stands on it. */
export function theSled(to: Object3D, { x, z, turn }: Place, sign: string) {
  const all = new Group();
  const one = put(all, new Group(), [x, high(x, z), z]);
  one.rotation.y = turn;
  for (const side of [-0.46, 0.46]) {
    solid(one, tube([[-1.2, 0.08, side], [0.8, 0.08, side], [1.2, 0.2, side], [1.42, 0.52, side], [1.2, 0.7, side]], 0.055, 26, 8), paint(RED));
    for (const q of [-0.85, 0, 0.75]) solid(one, rod(0.045, 0.32, { fine: 8 }), paint(WOOD), [q, 0.24, side]);
  }
  for (let i = 0; i < 4; i++) solid(one, box(2.2, 0.08, 0.24, 0.03), paint('#b57a48'), [-0.1, 0.43, -0.42 + i * 0.28]);
  solid(all, rod(0.075, 2.6, { fine: 12 }), paint(WOOD), [x - 0.6, high(x, z) + 1.15, z - 1.3]);
  to.add(weld(all));
  board(to, [sign], [x - 0.6, high(x, z) + 1.9, z - 1.16], { high: 0.5 });

  const parcel = put(to, new Group(), [x - 0.1, high(x, z) + 0.47, z]);
  parcel.rotation.y = turn;
  const box_ = put(parcel, new Group());
  solid(box_, box(0.98, 0.8, 0.86, 0.05), paint('#e0523f'), [0, 0.4, 0]);
  solid(box_, brick(0.13, 0.82, 0.885), paint('#fff1cf'), [-0.28, 0.4, 0]);
  solid(box_, brick(1, 0.82, 0.13), paint('#fff1cf'), [0, 0.4, 0]);
  for (const side of [-1, 1]) solid(box_, ring(0.13, 0.04, 16), paint('#fff1cf'), [-0.28 + side * 0.11, 0.9, 0]).rotation.set(0.4, 0, side * 0.7);
  solid(box_, box(0.6, 0.36, 0.04, 0.06), paint('#fffaf0'), [0.16, 0.36, 0.45], false);
  weld(box_);
  words(parcel, 'Mia', 0.27, [0.16, 0.36, 0.482], { color: '#16204a', weight: 800 });
  return parcel;
}
export function sled(to: Object3D): Act {
  const parcel = theSled(to, SLED, 'NORTH');
  const { y } = parcel.position;
  return (t) => {
    // it comes down softly when the last step has run
    const u = ease.inOut(win(T.loaded - 0.9, T.loaded, t));
    parcel.visible = u > 0;
    parcel.scale.setScalar(Math.max(0.001, win(0, 0.3, u)));
    parcel.position.y = y + (1 - u) * 2.4;
  };
}

/** The app of the evening: a screen with a list. Its towns are the ones that the record holds after each step. Returns what sets how much of it is there, and the step. */
export function screenOf(to: Object3D, { towns }: Pick<Tale, 'towns'>): (there: number, step: number) => void {
  const one = put(to, new Group(), [SCREEN.x, high(SCREEN.x, SCREEN.z), SCREEN.z]);
  one.rotation.y = SCREEN.turn;
  const still = put(one, new Group());
  const [wide, tall] = [6.4, 4.1];
  solid(still, box(wide + 0.3, tall + 0.3, 0.22, 0.42), paint('#e8edfb'), [0, tall / 2 + 0.7, -0.14]);
  for (const x of [-1.9, 1.9]) solid(still, rod(0.1, 1.2, { fine: 12 }), paint('#c5cfe8'), [x, 0.4, -0.14]);
  weld(still);
  solid(one, box(wide, tall, 0.06, 0.3), lamp('#2b2a6e', 0.55), [0, tall / 2 + 0.7, 0], false);
  words(one, 'The list', 0.5, [-wide / 2 + 0.5, tall + 0.05, 0.05], { color: '#ffffff', from: 'left' });
  const rows = towns[0]!.map(([name], i) => {
    const y = tall - 0.85 - i * 0.95;
    solid(one, box(wide - 0.8, 0.76, 0.03, 0.14), lamp('#4442a0', 0.4), [0, y, 0.04], false);
    words(one, name, 0.44, [-wide / 2 + 0.75, y, 0.08], { color: '#ffffff', from: 'left' });
    return [...new Set(towns.map((after) => after[i]![1]))].map((town) => ({ town, i, word: words(one, town || 'empty', 0.44, [wide / 2 - 1.55, y, 0.08], { color: town ? '#cfd6ff' : '#ffb35c' }) }));
  }).flat();
  return (there, step) => {
    size(one, there);
    for (const { town, i, word } of rows) word.visible = towns[step]![i]![1] === town;
  };
}
export function screen(to: Object3D, tale: Tale): Act {
  const set = screenOf(to, tale);
  return (t) => set(pop(t, T.app + 0.9), Math.max(0, EVENING.findLastIndex(({ at }) => t >= at + 0.2)));
}
