/** What is said in the film, and the mark that foottrace sets where the record ends. */
import type { Group, Object3D } from 'three';
import type { V } from '../../film/look.ts';
import { during } from '../../film/math.ts';
import { MIA, NIGHT, helperAt, high } from '../plan.ts';
import { T } from '../script.ts';
import type { Tale } from '../tale.ts';
import { SAYS } from './mia.ts';
import { board, pop, size, type Act } from './stage.ts';

export function talk(to: Object3D, { mark }: Tale): Act {
  const at: V = [MIA.x - 0.4, high(MIA.x, MIA.z) + 3.55, MIA.z];
  const { x: first, z: firstZ } = NIGHT[0]!;
  const edge = board(to, mark.split(' — ').map((text) => ({ text, small: true, color: '#ffc247' })), [first - 5.2, high(first - 5.2, firstZ) + 0.05, firstZ + 0.4], { high: 0.62, dark: true });
  edge.rotation.x = -0.3;
  const shown: readonly (readonly [Group, from: number, until: number])[] = [
    [board(to, ['I live in the South.', 'Why North?'], at, { tail: 0.3 }), ...SAYS.asks],
    [board(to, ['Now I know why.'], at, { tail: 0.3 }), ...SAYS.thanks],
    [edge, T.ends + 0.8, T.app + 0.6],
  ];
  // it has no track to look at, so it has only questions
  const asks = [[-1.9, 0.9], [0.1, 1.55], [2, 0.8]].map(([x, y], i) => ({ x: x!, y: y!, i, one: board(to, ['?'], [0, 0, 0], { high: 0.62, dark: true }) }));
  return (t, clock) => {
    for (const [one, from, until] of shown) size(one, pop(t, from, until));
    const { x, y, z } = helperAt(t);
    for (const { x: dx, y: dy, i, one } of asks) {
      size(one, during(t, T.guess + 0.9 + i * 0.35, T.title - 0.1, 0.4));
      one.position.set(x + dx, y + dy + Math.sin(clock * 1.2 + i * 2) * 0.08, z);
    }
  };
}
