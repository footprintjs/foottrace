/** The tower of the clock: old stone with a steep roof of slate, a bell above the dial, and below it a high window with the large pendulum in it. Its middle is that of the dial. */
import { AdditiveBlending, BufferGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path, PlaneGeometry, Shape, SphereGeometry, TorusGeometry, Vector2, type Material, type Object3D } from 'three';
import { box, brick, halo, lamp, paint, put, rod, solid, weld } from '../../film/look.ts';
import { CLOCK } from '../plan.ts';
import { METAL, brushed } from './metal.ts';
import { STONE } from './stone.ts';
import { bootShape, joined, wheel } from './works.ts';
import { milky } from './dial.ts';

/** Where the ground is, how far out from its middle the walls go, and how deep the tower is. */
export const [GROUND, STAGE, SHAFT, DEPTH] = [-CLOCK.y / (CLOCK.r / 5.4) - 0.4, 6.25, 5.5, 11.6];
/** The window with the pendulum: half as wide as it is, where it begins, where its arch begins, and its top. */
const WINDOW = { half: 3.1, low: -14.9, arch: -10.6, top: -7.75 } as const;
/** From the middle of the dial, where it hangs, down to the middle of its disc. */
const LONG = 11.7;
/** How far it swings to each side, in radians. */
const WIDE = 0.1;
const SNOW = '#eef0f4';

const deep = (shape: Shape, depth: number, bevel = 0.06) => new ExtrudeGeometry(shape, { depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 24 });
/** An opening with a pointed arch. */
export function pointed(half: number, low: number, arch: number, top: number): Shape {
  const up = top - arch;
  return new Shape().moveTo(-half, low).lineTo(half, low).lineTo(half, arch).bezierCurveTo(half, arch + up * 0.52, half * 0.5, arch + up * 0.86, 0, top).bezierCurveTo(-half * 0.5, arch + up * 0.86, -half, arch + up * 0.52, -half, arch).lineTo(-half, low);
}
const holeOf = (shape: Shape) => new Path(shape.getPoints(24));
const wall = (half: number, low: number, top: number) => new Shape([[-half, low], [half, low], [half, top], [-half, top]].map(([x, y]) => new Vector2(x, y)));
const edged = (shape: BufferGeometry) => { const one = shape.index ? shape.toNonIndexed() : shape; one.computeVertexNormals(); return one; };
/** Something with four or eight sides that gets narrower: `[how far out, how high]`, from below. */
export function rising(points: readonly (readonly [number, number])[], sides = 4): BufferGeometry {
  const out = 1 / Math.cos(Math.PI / sides);
  return joined(...points.slice(1).map(([half, high], i) => { const [below, low] = points[i]!; return edged(new CylinderGeometry(Math.max(half, 0.001) * out, below * out, high - low, sides, 1, true).rotateY(Math.PI / sides).translate(0, (high + low) / 2, 0)); }));
}
const turned = (points: readonly (readonly [number, number])[], fine = 24) => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), fine);
/** A point of gold: a ball with a needle on it. */
const finial = () => turned([[0.2, 0], [0.12, 0.25], [0.34, 0.5], [0.42, 0.78], [0.3, 1.04], [0.1, 1.2], [0.07, 1.7], [0, 2.3]]);

export interface Tower {
  /** What the pendulum hangs on. It turns around the middle of the dial. */
  readonly pendulum: Object3D;
  /** The small wheels in the corners beside the dial. */
  readonly corners: readonly Object3D[];
  /** The light behind the window. */
  readonly warm: Object3D;
}
/** `dial` is how large the opening for the dial is. */
export function towerOf(to: Object3D, dial: number): Tower {
  const all = put(to, new Group());
  const add = (shape: BufferGeometry, material: Material, x = 0, y = 0, z = 0) => solid(all, shape, material, [x, y, z]);
  const both = (does: (side: 1 | -1) => void) => { does(1); does(-1); };
  const MIDDLE = -DEPTH / 2;
  /** A course of stone all around: `[how far out, how high]`, from below. Returns where it ends. */
  const course = (from: number, rows: readonly (readonly [number, number])[], material: Material = STONE.trim) => rows.reduce((y, [half, high]) => { add(brick(half * 2, high, DEPTH + (half - STAGE) * 2), material, 0, y + high / 2, MIDDLE); return y + high; }, from);
  /** Snow that lies on an edge. */
  const lies = (half: number, y: number, over = 0) => add(box(half * 2, 0.15, 0.6, 0.07, 4), paint(SNOW), 0, y + 0.05, over);

  // the shaft with its high window, and what is behind it
  const front = wall(SHAFT, GROUND, -6.7);
  front.holes.push(holeOf(pointed(WINDOW.half, WINDOW.low, WINDOW.arch, WINDOW.top)));
  add(deep(front, 0.7, 0.05), STONE.body, 0, 0, -1.05);
  for (const [out, inner, z, depth, of] of [[0.66, 0.18, -0.5, 0.34, STONE.trim], [0.16, -0.12, -0.9, 0.5, STONE.iron]] as const) {
    const frame = pointed(WINDOW.half + out, WINDOW.low - 0.1, WINDOW.arch, WINDOW.top + out * 0.95);
    frame.holes.push(holeOf(pointed(WINDOW.half + inner, WINDOW.low + 0.05, WINDOW.arch, WINDOW.top + inner * 0.95)));
    add(deep(frame, depth, 0.07), of, 0, 0, z);
  }
  add(box(WINDOW.half * 2 + 2.1, 0.5, 1.5, 0.1, 3), STONE.trim, 0, WINDOW.low - 0.22, -0.3);
  lies(WINDOW.half + 0.9, WINDOW.low + 0.02, 0.05);
  add(brick(WINDOW.half * 2 + 1, 8.4, 0.3), STONE.back, 0, -11, -3.8);
  add(brick(WINDOW.half * 2 + 1, 0.3, 3.2), STONE.back, 0, WINDOW.low - 0.2, -2.4);
  both((side) => add(brick(0.3, 8.4, 3), STONE.back, side * (WINDOW.half + 0.35), -11, -2.4));
  both((side) => add(brick(0.6, -6.7 - GROUND, DEPTH - 0.6), STONE.body, side * (SHAFT - 0.3), (GROUND - 6.7) / 2, MIDDLE - 0.3));

  // a door at its foot, with a step and a lamp at each side
  const door = pointed(1.75, GROUND, GROUND + 3.1, GROUND + 5.1);
  const around = pointed(2.3, GROUND, GROUND + 3.1, GROUND + 5.75);
  around.holes.push(holeOf(door));
  add(deep(around, 0.5, 0.09), STONE.trim, 0, 0, -0.4);
  add(deep(door, 0.1, 0.02), STONE.iron, 0, 0, -0.3);
  add(brick(0.08, 4.9, 0.1), METAL.old, 0, GROUND + 2.4, -0.12);
  both((side) => { add(new SphereGeometry(0.13, 14, 10), METAL.gold, side * 0.3, GROUND + 2, -0.08); for (const y of [1, 3]) add(box(1.15, 0.12, 0.08, 0.04, 2), METAL.old, side * 0.95, GROUND + y, -0.14); });
  for (const [half, high, out] of [[3.2, 0.62, 1.5], [2.7, 0.92, 0.9]] as const) add(box(half * 2, high, out * 2, 0.08, 2), STONE.trim, 0, GROUND + high / 2, 0);

  // the corners: eight-sided from the ground up, and a small spire on each
  const TOP = 13.05;
  for (const x of [-1, 1]) for (const z of [0, -DEPTH]) {
    const at = [x * (STAGE + 0.5), 0, z - (z ? -0.35 : 0.45)] as const;
    add(rising([[1.5, GROUND], [1.5, GROUND + 1.6], [1.16, GROUND + 2], [1.16, -7], [1.34, -6.8], [1.34, -6.45], [1.05, -6.2], [1.05, 6.2], [1.3, 6.5], [1.3, 7.3], [0.98, 7.6], [0.98, TOP - 0.7], [1.22, TOP - 0.4], [1.22, TOP]], 8), STONE.trim, ...at);
    add(rising([[1.12, TOP], [0.72, TOP + 1.1], [0.32, TOP + 2.9], [0, TOP + 4.3]], 8), STONE.slate, ...at);
    add(finial().scale(0.62, 0.62, 0.62), METAL.gold, at[0], TOP + 3.9, at[2]);
  }

  // the stage of the dial: a wall with a round opening in a square of gold
  course(-7.35, [[STAGE + 0.1, 0.3], [STAGE + 0.45, 0.36]]);
  const face = wall(STAGE, -6.7, 6.7);
  face.holes.push(new Path().absarc(0, 0, dial, 0, Math.PI * 2, true));
  add(deep(face, 0.5, 0.04), STONE.body, 0, 0, -0.6);
  both((side) => add(brick(0.5, 13.4, DEPTH - 0.6), STONE.body, side * (STAGE - 0.25), 0, MIDDLE - 0.3));
  // the other sides have a dial too, only to look at
  both((side) => {
    const other = put(to, new Group(), [side * (STAGE + 0.02), 0, MIDDLE - 0.3]);
    other.rotation.y = (side * Math.PI) / 2;
    solid(other, new CylinderGeometry(4.75, 4.75, 0.06, 72).rotateX(Math.PI / 2), milky(), [0, 0, 0.05], false);
    for (const [far, thick] of [[4.9, 0.3], [3.9, 0.07], [2.5, 0.11]] as const) solid(other, new TorusGeometry(far, thick, 10, 72), METAL.black, [0, 0, 0.12]);
    for (let i = 0; i < 10; i++) solid(other, brick(0.12, 2.3, 0.08).translate(0, 3.65, 0).rotateZ(((i + 0.5) / 10) * Math.PI * 2), METAL.black, [0, 0, 0.14]);
    for (const [long, wide, turn] of [[3.7, 0.16, 0], [2.4, 0.24, 1]] as const) solid(other, box(wide, long, 0.08, 0.05, 2).translate(0, long / 2 - 0.4, 0).rotateZ(turn), METAL.black, [0, 0, 0.3]);
    weld(other);
  });
  for (const [half, wide, of, z] of [[5.86, 0.34, STONE.trim, 0.02], [5.5, 0.09, METAL.gold, 0.14]] as const) both((side) => {
    add(box(half * 2 + wide, wide, 0.3, 0.05, 2), of, 0, side * half, z);
    add(box(wide, half * 2, 0.3, 0.05, 2), of, side * half, 0, z);
  });

  // over it a cornice on small blocks, and the room of the bell with its open arches
  let y = course(6.7, [[STAGE + 0.15, 0.3]]);
  for (let i = -8; i <= 8; i++) add(box(0.34, 0.42, 0.5, 0.05, 2), STONE.trim, i * 0.66, y + 0.2, 0.2);
  y = course(y, [[STAGE + 0.05, 0.42], [STAGE + 0.6, 0.3]]);
  lies(STAGE + 0.2, y, 0.42);
  const bells = wall(STAGE - 0.6, y, y + 4.4);
  for (const x of [-3.05, 0, 3.05]) bells.holes.push(holeOf(pointed(1.02, y + 0.75, y + 2.5, y + 3.95).getPoints(24).reduce((s, p, i) => (i ? s.lineTo(p.x + x, p.y) : s.moveTo(p.x + x, p.y)), new Shape())));
  add(deep(bells, 0.5, 0.05), STONE.body, 0, 0, -0.95);
  both((side) => add(brick(0.5, 4.4, DEPTH - 1.4), STONE.body, side * (STAGE - 0.85), y + 2.2, MIDDLE - 0.2));
  add(brick(STAGE * 2 - 1.6, 4.4, 0.2), STONE.back, 0, y + 2.2, -4.6);
  add(turned([[1.0, 0], [0.98, 0.12], [0.8, 0.3], [0.66, 0.75], [0.6, 1.2], [0.42, 1.55], [0, 1.68]], 30), METAL.old, 0, y + 1.35, -2.4);
  add(brick(2, 0.24, 0.3), STONE.iron, 0, y + 3.2, -2.4);
  y = course(y + 4.4, [[STAGE - 0.35, 0.3], [STAGE + 0.05, 0.36]]);
  lies(STAGE - 0.4, y, 0.12);

  // the roof: steep, with a small lantern on it and a point of gold
  add(rising([[STAGE - 0.55, y], [STAGE - 1.5, y + 1.2], [2.0, y + 6.4]]), STONE.slate, 0, 0, MIDDLE);
  const up = y + 6.4;
  add(rising([[2.0, up], [2.35, up + 0.2], [2.35, up + 0.42], [1.5, up + 0.5], [1.5, up + 2], [1.95, up + 2.15], [1.95, up + 2.35]], 4), STONE.trim, 0, 0, MIDDLE);
  add(rising([[1.75, up + 2.35], [1.05, up + 3.4], [0.2, up + 6.2]]), STONE.slate, 0, 0, MIDDLE);
  add(finial().scale(1.15, 1.15, 1.15), METAL.gold, 0, up + 6, MIDDLE);
  // a small gable in the roof, and its window
  const gable = put(all, new Group(), [0, y + 0.55, -1.15]);
  solid(gable, deep(new Shape([[-1.15, 0], [1.15, 0], [1.15, 1.5], [0, 3.1], [-1.15, 1.5]].map(([x, v]) => new Vector2(x, v))), 1.6, 0.05), STONE.trim, [0, 0, -1.4]);
  weld(all);

  const lights = put(to, new Group());
  const lit = lamp('#ffb75e', 1.15);
  solid(lights, new ExtrudeGeometry(pointed(0.52, 0, 0.95, 1.75), { depth: 0.02, bevelEnabled: false }), lit, [0, y + 0.98, -0.86], false);
  for (const x of [-0.75, 0.75]) solid(lights, box(0.55, 0.95, 0.05, 0.05), lit, [x, up + 1.2, MIDDLE + 1.52], false);
  for (const x of [-3.05, 0, 3.05]) halo(to, '#ffab52', 5, 0.34, [x, 9.8, -0.5]).renderOrder = 3;
  both((side) => {
    solid(lights, box(0.42, 0.62, 0.42, 0.08, 3), lit, [side * 3.05, GROUND + 3.7, 0.25], false);
    solid(lights, new ConeGeometry(0.42, 0.4, 4).rotateY(Math.PI / 4), STONE.iron, [side * 3.05, GROUND + 4.2, 0.25], false);
    solid(lights, rod(0.05, 0.7, { fine: 8 }).rotateX(Math.PI / 2), STONE.iron, [side * 3.05, GROUND + 3.45, -0.05], false);
    halo(to, '#ffab52', 4.2, 0.5, [side * 3.05, GROUND + 3.7, 0.6]).renderOrder = 3;
  });

  const pendulum = put(to, new Group(), [0, 0, -1.9]);
  const disc = put(pendulum, new Group(), [0, -LONG, 0]);
  solid(pendulum, brick(0.2, LONG - dial, 0.08), METAL.old, [0, -(LONG + dial) / 2, 0]); // only what is under the dial, because the way into the clock is behind it
  solid(disc, new SphereGeometry(1.95, 72, 40).scale(1, 1, 0.17), brushed(METAL.gold));
  solid(disc, new TorusGeometry(1.93, 0.085, 12, 80), METAL.old);
  solid(disc, rod(0.09, 0.8, { fine: 12 }), METAL.brass, [0, -2.15, 0]);
  const boot = solid(disc, bootShape(false, 0.1), METAL.print, [0, 0, 0.3]); // it walks up, back to the dial
  boot.scale.set(1, 1, 0.6);
  boot.rotation.z = Math.PI / 2;

  const pane = put(to, new Mesh(new PlaneGeometry(WINDOW.half * 2, WINDOW.top - WINDOW.low), new MeshStandardMaterial({ color: '#fff1da', metalness: 0, roughness: 0.03, transparent: true, opacity: 0.05, depthWrite: false, blending: AdditiveBlending, envMapIntensity: 1.6 })), [0, (WINDOW.top + WINDOW.low) / 2, -0.9]);
  pane.renderOrder = 5;
  const warm = halo(to, '#ffab52', 13, 0.26, [0, -11.4, 0.3]);
  warm.renderOrder = 3;

  const [small, shine] = [wheel(0.72, 5, 0.12), brushed(METAL.brass)];
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, v]) => {
    solid(to, new CylinderGeometry(0.86, 0.86, 0.06, 40).rotateX(Math.PI / 2), STONE.iron, [x! * 4.52, v! * 4.52, 0.02]);
    return solid(to, small, shine, [x! * 4.52, v! * 4.52, 0.08]);
  });
  return { pendulum, corners, warm };
}
/** How far the pendulum is turned when it is `out`, from -1 to 1. */
export const leans = (out: number) => out * WIDE;
