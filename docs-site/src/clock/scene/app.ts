/** The app as it stood after one of its steps. The towns in it are those that the record holds. */
import { ExtrudeGeometry, Group, Shape, TorusGeometry, type Object3D } from 'three';
import { box, halo, lamp, paint, put, ring, rod, solid, weld, words, type V } from '../../film/look.ts';
import type { Told } from '../steps.ts';

export type Screen = Told['app'][number];
const [WIDE, TALL] = [3.1, 2.12];
const [INK, PALE, EMPTY] = ['#ffffff', '#cfd6ff', '#ffb35c'];
/** Where each row is, and where the button and the lock are. A pointer goes to them. */
export const rowAt = (i: number) => TALL / 2 - 0.62 - i * 0.43;
export const [SEND, LOCK] = [[WIDE / 2 - 0.62, -TALL / 2 + 0.2], [WIDE / 2 - 0.3, TALL / 2 - 0.22]] as const;

/** `looks` is the row that the story is about, and `wrote` are those that this step wrote. */
export function appOf(to: Object3D, { towns, open, sent }: Screen, { looks, wrote = [] }: { readonly looks: string; readonly wrote?: readonly string[] }): Group {
  const one = put(to, new Group());
  const still = put(one, new Group());
  solid(still, box(WIDE + 0.17, TALL + 0.17, 0.12, 0.2), paint('#e8edfb'), [0, 0, -0.08]);
  for (const x of [-0.9, 0.9]) solid(still, rod(0.05, 0.7, { fine: 10 }), paint('#b9c4e4'), [x, -TALL / 2 - 0.3, -0.1]);
  weld(still);
  solid(one, box(WIDE, TALL, 0.04, 0.14), lamp('#242463', 0.6), [0, 0, 0], false);
  words(one, 'The list', 0.24, [-WIDE / 2 + 0.2, LOCK[1], 0.04], { color: INK, from: 'left' });
  // the lock: only an open list can be changed
  const lock = put(one, new Group(), [LOCK[0], LOCK[1] - 0.03, 0.05]);
  const gold = lamp(open ? '#ffc247' : '#9aa6d8', 0.7);
  solid(lock, box(0.2, 0.15, 0.05, 0.03), gold, [0, 0, 0], false);
  const bow = solid(lock, new TorusGeometry(0.062, 0.018, 8, 18, Math.PI), gold, [open ? -0.112 : 0, 0.085, 0], false);
  solid(lock, rod(0.018, 0.05, { fine: 8 }), gold, [0.062, 0.08, 0], false).visible = !open;
  bow.position.y = open ? 0.1 : 0.085;
  towns.forEach(([name, town], i) => {
    const y = rowAt(i);
    const [mine, fresh] = [name === looks, wrote.includes(name)];
    solid(one, box(WIDE - 0.3, 0.37, 0.02, 0.08), lamp(mine ? '#5a53c8' : '#3b3a92', 0.5), [0, y, 0.03], false);
    words(one, name, 0.22, [-WIDE / 2 + 0.33, y, 0.06], { color: INK, from: 'left' });
    const [w, x] = [1.32, WIDE / 2 - 0.9];
    if (mine) solid(one, box(w + 0.07, 0.345, 0.02, 0.07), lamp('#ffc247', 1.1), [x, y, 0.035], false);
    solid(one, box(w, 0.275, 0.02, 0.05), lamp('#17184a', 0.7), [x, y, 0.045], false);
    words(one, town || 'empty', 0.21, [x, y, 0.07], { color: town ? (fresh ? '#ffdc94' : PALE) : EMPTY, weight: town ? 700 : 600 });
    if (mine) halo(one, '#ffb02e', 1.9, 0.2, [x, y, 0.1]);
  });
  solid(one, box(0.86, 0.24, 0.03, 0.07), lamp(sent ? '#ffc247' : '#4745a4', sent ? 0.9 : 0.5), [SEND[0], SEND[1], 0.04], false);
  words(one, sent ? 'Sent' : 'Send', 0.165, [SEND[0], SEND[1], 0.065], { color: sent ? '#221500' : PALE });
  return one;
}

/** Who acts: a pointer with a name beside it, as in an app that many use at once. */
export function pointer(to: Object3D, who: string, at: V, color: string, stands: 'left' | 'right'): Group {
  const one = put(to, new Group(), at);
  const shape = new Shape();
  ([[0, 0], [0.01, -0.36], [0.095, -0.275], [0.16, -0.415], [0.225, -0.385], [0.162, -0.25], [0.275, -0.24]] as const).forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  const bevel = { bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 };
  solid(one, new ExtrudeGeometry(shape, { depth: 0.03, ...bevel, bevelOffset: 0.022 }), paint('#ffffff'), [0, 0, 0], false);
  solid(one, new ExtrudeGeometry(shape, { depth: 0.035, ...bevel }), lamp(color, 0.7), [0, 0, 0.012], false);
  const tag = put(one, new Group());
  const wide = words(tag, who, 0.185, [0, 0, 0.045], { color: '#1a1230', weight: 700 }).wide + 0.2;
  solid(tag, box(wide, 0.3, 0.05, 0.09), lamp(color, 0.7), [0, 0, 0], false);
  if (stands === 'left') tag.position.set(-0.14 - wide / 2, -0.06, 0.03);
  else tag.position.set(0.26 + wide / 2, -0.44, 0.03);
  return one;
}

/** A letter with the list in it. */
export function letter(to: Object3D, at: V, size: number, { open = false } = {}): Group {
  const one = put(to, new Group(), at);
  one.scale.setScalar(size);
  const [w, h] = [1.5, 1];
  solid(one, box(w, h, 0.1, 0.06), paint('#fff4dc'), [0, 0, 0]);
  const flap = new Shape().moveTo(-w / 2 + 0.03, 0).lineTo(0, -0.56).lineTo(w / 2 - 0.03, 0);
  flap.closePath();
  const lid = solid(one, new ExtrudeGeometry(flap, { depth: 0.03, bevelEnabled: false }), paint(open ? '#f0dfba' : '#f6e7c6'), [0, h / 2 - 0.02, open ? -0.03 : 0.05]);
  if (open) lid.scale.y = -1;
  else solid(one, ring(0.09, 0.05, 18).scale(1, 1, 0.6), paint('#d8483b'), [0, -0.03, 0.09], false);
  return one;
}
