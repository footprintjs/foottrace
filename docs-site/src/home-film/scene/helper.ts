/** The one who finds out: a small robot that floats, and looks at one track after the other. */
import { Group, type Object3D } from 'three';
import { ball, box, gloss, lamp, paint, put, solid, tube, weld } from '../../film/look.ts';
import { clamp, during, lerp, win } from '../../film/math.ts';
import { helperAt, looksAt } from '../plan.ts';
import { T } from '../script.ts';
import { size, type Act } from './stage.ts';

const SHELL = '#fbf5e6';
/** What it does at a moment: where it is, how fast it goes, whether it looks at a track, and whether it is at a loss. */
export interface Helping { readonly x: number; readonly y: number; readonly z: number; readonly dx: number; readonly dy: number; readonly there: number; readonly looks: number; readonly lost: number; /** for how it looks around when it is lost */ readonly t: number }
export function helperOf(to: Object3D): (does: Helping, clock: number) => void {
  const one = put(to, new Group());
  const skull = put(one, new Group());
  solid(skull, ball(0.72, 40), paint(SHELL)).scale.set(1.12, 0.94, 0.9);
  for (const side of [-1, 1]) solid(skull, box(0.34, 0.34, 0.14, 0.16), paint('#5b8cff'), [side * 0.82, 0, 0]).rotation.y = Math.PI / 2;
  solid(skull, tube([[0, 0.62, 0], [0.02, 0.82, 0], [0.1, 0.98, 0]], 0.035, 8), paint(SHELL));
  weld(skull);
  solid(one, box(1.14, 0.66, 0.32, 0.31, 8), gloss('#121a3c'), [0, 0.02, 0.58], false);
  const eyes = [-0.24, 0.24].map((x) => solid(one, box(0.17, 0.3, 0.05, 0.08), lamp('#86c6ff', 1.7), [x, 0.02, 0.75], false));
  const tip = solid(one, ball(0.1, 16), lamp('#ffc247', 1.4), [0.12, 1.04, 0], false);

  return ({ x, y, z, dx, dy, there, looks, lost, t }, clock) => {
    size(one, there * 1.15);
    if (!there) return;
    one.position.set(x, y + Math.sin(clock * 1.7) * 0.09, z);
    one.rotation.set(lerp(-0.2, 0.16, looks) - dy * 0.01, clamp(dx * 0.09, -0.6, 0.6) - looks * 0.75 + lost * Math.sin(t * 1.9) * 0.55, clamp(-dx * 0.035, -0.22, 0.22) + lost * Math.sin(t * 1.3) * 0.08);
    const blink = Math.abs(((clock * 0.27) % 1) - 0.5) < 0.016 ? 0.12 : 1;
    eyes.forEach((eye, i) => {
      eye.position.x = (i ? 0.24 : -0.24) + clamp(dx * 0.02, -0.08, 0.08);
      eye.position.y = 0.02 - looks * 0.08;
      eye.scale.y = blink * (lost > 0.5 && i ? 0.6 : 1);
    });
    tip.scale.setScalar(1 + Math.sin(clock * 3) * 0.1 + win(0.2, 1, looks) * 0.5);
  };
}
export function helper(to: Object3D): Act {
  const set = helperOf(to);
  return (t, clock) => {
    const { x, y, z, there } = helperAt(t);
    const soon = helperAt(t + 0.15);
    set({ x, y, z, there, dx: (soon.x - x) / 0.15, dy: (soon.y - y) / 0.15, looks: looksAt(t), lost: during(t, T.guess, T.title, 0.5), t }, clock);
  };
}
