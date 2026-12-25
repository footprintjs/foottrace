/** Mia, who asks why. */
import { CylinderGeometry, Group, SphereGeometry, TorusGeometry, type Object3D } from 'three';
import { ball, box, paint, pill, put, ring, rod, solid, weld } from '../../film/look.ts';
import { during, ease, lerp, win } from '../../film/math.ts';
import { MIA, high } from '../plan.ts';
import { T } from '../script.ts';
import { pop, size, type Act } from './stage.ts';

const [COAT, SKIN, HAIR, WOOL, SCARF] = ['#ffb524', '#c98a5e', '#3a1d14', '#fdf6ea', '#7a5bd0'];
/** When she speaks: she asks, and at the end she is glad. */
export const SAYS = { asks: [T.asks + 1.1, T.wind - 0.2], thanks: [T.dawn + 3.4, Infinity] } as const;
/** What she does at a moment, each 0..1. */
export interface Asking { readonly there: number; readonly glad: number; readonly shrugs: number; readonly jumps: number; readonly speaks: boolean }
export function miaOf(to: Object3D): (does: Asking, clock: number) => void {
  const all = put(to, new Group(), [MIA.x, high(MIA.x, MIA.z), MIA.z]);
  all.rotation.y = MIA.turn;
  const body = put(all, new Group());
  for (const x of [-0.2, 0.2]) {
    solid(body, pill(0.15, 0.3), paint('#2c3a78'), [x, 0.42, 0]);
    solid(body, ball(0.2, 18), paint('#5b3a86'), [x, 0.12, 0.08]).scale.set(1, 0.68, 1.4);
  }
  // a coat that gets wider at the bottom, with a seam of wool
  solid(body, new CylinderGeometry(0.34, 0.56, 0.96, 28), paint(COAT), [0, 1.06, 0]).scale.z = 0.82;
  solid(body, ball(0.36, 26), paint(COAT), [0, 1.5, 0]).scale.set(1.05, 0.7, 0.9);
  solid(body, ring(0.55, 0.075, 32).rotateX(Math.PI / 2), paint(WOOL), [0, 0.6, 0]).scale.set(1, 1, 0.82);
  for (const y of [0.92, 1.16, 1.38]) solid(body, ball(0.045, 10), paint('#5b3a86'), [0, y, 0.4 - (y - 0.92) * 0.16], false);
  solid(body, ring(0.33, 0.13).rotateX(Math.PI / 2), paint(SCARF), [0, 1.72, 0]).scale.set(1, 0.95, 0.9);
  solid(body, box(0.2, 0.56, 0.09, 0.07), paint(SCARF), [-0.2, 1.42, 0.38]).rotation.z = -0.1;
  weld(body);
  const arms = [-1, 1].map((side) => {
    const one = put(all, new Group(), [side * 0.4, 1.56, 0]);
    solid(one, pill(0.13, 0.46), paint(COAT), [0, -0.3, 0]);
    solid(one, ring(0.13, 0.05, 16).rotateX(Math.PI / 2), paint(WOOL), [0, -0.58, 0]);
    solid(one, ball(0.15, 16), paint(SCARF), [0, -0.7, 0]);
    return weld(one);
  });
  const head = put(all, new Group(), [0, 2.26, 0]);
  const skull = put(head, new Group());
  solid(skull, ball(0.5, 32), paint(SKIN));
  solid(skull, new SphereGeometry(0.54, 30, 18, 0, Math.PI * 2, 0, Math.PI * 0.56), paint(HAIR), [0, 0.02, -0.05]).rotation.x = -0.52;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) solid(skull, ball(0.125 - i * 0.012, 14), paint(HAIR), [side * (0.44 + i * 0.012), -0.3 - i * 0.17, 0.1 + i * 0.03]);
    solid(skull, ball(0.075, 10), paint(SCARF), [side * 0.48, -0.94, 0.19]);
  }
  solid(skull, new SphereGeometry(0.565, 30, 16, 0, Math.PI * 2, 0, Math.PI * 0.42), paint(WOOL), [0, 0.09, -0.03]).rotation.x = -0.24;
  solid(skull, ring(0.52, 0.09, 32).rotateX(Math.PI / 2), paint('#efe2cb'), [0, 0.24, 0.02]).rotation.x = -0.24;
  solid(skull, ball(0.17, 16), paint(SCARF), [0, 0.72, -0.16]);
  solid(skull, ball(0.06, 12), paint('#b57549'), [0, -0.07, 0.5], false);
  weld(skull);
  const eyes = [-0.17, 0.17].map((x) => solid(head, ball(0.062, 14), paint('#1a1f3d'), [x, 0.04, 0.465], false));
  // half a ring, upside down: as it gets flat and turns over, a smile becomes a frown
  const mouth = solid(head, new TorusGeometry(0.1, 0.026, 8, 18, Math.PI).rotateZ(Math.PI), paint('#6b1f22'), [0, -0.2, 0.455], false);
  mouth.rotation.x = 0.3;
  const brows = [-1, 1].map((side) => solid(head, rod(0.03, 0.18, { fine: 8 }).rotateZ(Math.PI / 2), paint(HAIR), [side * 0.18, 0.16, 0.465], false));

  return ({ there, glad, shrugs, jumps, speaks }, clock) => {
    size(all, there * 1.12);
    if (!all.visible) return;
    const mood = lerp(-0.5, 1, glad);
    all.position.y = high(MIA.x, MIA.z) + Math.sin(Math.PI * jumps) * 0.22;
    const sway = Math.sin(clock * 1.6) * 0.03;
    arms[0]!.rotation.set(-shrugs * 0.5, 0, -0.25 - shrugs * 0.95 - glad * 2.1 - sway);
    arms[1]!.rotation.set(-shrugs * 0.5, 0, 0.25 + shrugs * 0.95 + sway);
    head.rotation.set((1 - glad) * 0.05, (1 - glad) * Math.sin(clock * 1.1) * 0.1 - glad * 0.1, Math.sin(clock) * 0.03);
    mouth.position.y = -0.2 - Math.max(0, -mood) * 0.13;
    mouth.scale.set(1, (Math.abs(mood) < 0.12 ? 0.12 : mood) * (speaks ? 1 + Math.sin(clock * 21) * 0.5 : 1), 1);
    const blink = Math.abs(((clock * 0.29) % 1) - 0.4) < 0.016 ? 0.1 : 1;
    for (const eye of eyes) eye.scale.y = blink;
    brows.forEach((brow, i) => {
      brow.rotation.z = (i ? -1 : 1) * lerp(0.12, 0.5, Math.max(0, -mood));
      brow.position.y = 0.16 + Math.max(0, mood) * 0.05;
    });
  };
}
export function mia(to: Object3D): Act {
  const set = miaOf(to);
  return (t, clock) => set({
    there: pop(t, T.asks - 0.3),
    glad: ease.inOut(win(T.dawn + 3, T.dawn + 3.6, t)),
    shrugs: during(t, SAYS.asks[0] + 0.1, SAYS.asks[0] + 2.6, 0.5),
    jumps: win(T.dawn + 3.2, T.dawn + 3.7, t),
    speaks: Object.values(SAYS).some(([from]) => t > from && t < from + 1.3),
  }, clock);
}
