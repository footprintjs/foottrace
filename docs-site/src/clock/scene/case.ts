/** The wooden case of the old clock: a roof with two scrolls, columns beside the dial, and a door of glass with the large pendulum and two weights behind it. Its middle is that of the dial. */
import { AdditiveBlending, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, Path, PlaneGeometry, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { box, brick, halo, put, rod, solid, weld } from '../../film/look.ts';
import { METAL, brushed } from './metal.ts';
import { WOOD } from './wood.ts';
import { bootShape, chainOf, wheel } from './works.ts';

/** Where the case stands on the snow, and how far out from its middle each part of it goes. */
export const [FOOT, HOOD, TRUNK, BASE] = [-15.9, 5.75, 4.45, 5.3];
/** The window in the door: half as wide as it is, where it begins and ends, and where its arch begins. */
const WINDOW = { half: 3.5, low: -13.95, arch: -8.3, top: -7 } as const;
/** From the middle of the dial, where it hangs, down to the middle of its disc. */
const LONG = 11.45;
/** How far it swings to each side, in radians. */
const WIDE = 0.125;

const deep = (shape: Shape, depth: number, bevel = 0.06) => new ExtrudeGeometry(shape, { depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 36 });
const arched = (half: number, low: number, arch: number, top: number) => new Shape().moveTo(-half, low).lineTo(half, low).lineTo(half, arch).absellipse(0, arch, half, top - arch, 0, Math.PI, false).lineTo(-half, low);
/** Something turned, with its foot at 0. Each point is how far out it goes, and how high that is. */
const turned = (points: readonly (readonly [number, number])[], fine = 28) => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), fine);
const finial = () => turned([[0.34, 0], [0.34, 0.1], [0.16, 0.2], [0.15, 0.32], [0.34, 0.46], [0.47, 0.72], [0.44, 0.94], [0.25, 1.16], [0.12, 1.36], [0.07, 1.7], [0, 1.95]]);

export interface Case {
  /** What the pendulum hangs on. It turns around the middle of the dial. */
  readonly pendulum: Object3D;
  /** The small wheels in the corners beside the dial. */
  readonly corners: readonly Object3D[];
  /** The light behind the glass of the door. */
  readonly warm: Object3D;
}
/** `dial` is how large the opening for the dial is. A clock that hangs on a wall can be `shorter` below the dial. */
export function caseOf(to: Object3D, dial: number, shorter = 0): Case {
  const DOOR = { ...WINDOW, low: WINDOW.low + shorter };
  const long = LONG - shorter;
  const all = put(to, new Group());
  const add = (shape: BufferGeometry, material: Material, x = 0, y = 0, z = 0) => solid(all, shape, material, [x, y, z]);
  const both = (does: (side: 1 | -1) => void) => { does(1); does(-1); };
  /** Boards that lie on each other, each one a little further out: `[how far out, how high]`, from below. */
  const steps = (rows: readonly (readonly [number, number])[], from: number, back: number, wood: Material = WOOD.trim) => rows.reduce((y, [half, high]) => { const over = half - rows[0]![0]; add(box(half * 2, high, back + over, 0.07, 3), wood, 0, y + high / 2, -back / 2 + over / 2); return y + high; }, from);

  // the hood: a front with a round opening, its sides, and a column at each of them
  const front = new Shape([[-HOOD, -5.9], [HOOD, -5.9], [HOOD, 5.8], [-HOOD, 5.8]].map(([x, y]) => new Vector2(x, y)));
  front.holes.push(new Path().absarc(0, 0, dial, 0, Math.PI * 2, true));
  add(deep(front, 0.4, 0.04), WOOD.body, 0, 0, -0.5);
  both((side) => {
    add(brick(0.4, 11.7, 3.4), WOOD.body, side * (HOOD - 0.2), 0, -2.2);
    add(turned([[0.42, -5.75], [0.42, -5.45], [0.3, -5.32], [0.36, -5.15], [0.3, -5], [0.33, -4.6], [0.33, 4.55], [0.29, 4.9], [0.37, 5.05], [0.29, 5.2], [0.42, 5.36], [0.42, 5.7]], 24), WOOD.dark, side * 6.05, 0, -0.02);
    for (const y of [-5.08, 5]) add(new TorusGeometry(0.34, 0.075, 10, 28).rotateX(Math.PI / 2), METAL.brass, side * 6.05, y, -0.02);
  });
  // the roof: two scrolls with a rose at their ends, and three points of brass
  const top = steps([[6.35, 0.26], [6.6, 0.3], [6.85, 0.2]], 5.75, 3.7);
  add(deep(new Shape().moveTo(-6.3, 0).lineTo(6.3, 0).bezierCurveTo(4.2, 0.35, 3, 1.5, 0.9, 1.55).lineTo(-0.9, 1.55).bezierCurveTo(-3, 1.5, -4.2, 0.35, -6.3, 0), 0.5, 0.03), WOOD.body, 0, top - 0.02, -0.75);
  both((side) => {
    const scroll = new Shape().moveTo(side * 6.65, 0).lineTo(side * 6.65, 0.42).bezierCurveTo(side * 4.7, 0.75, side * 3.9, 2.6, side * 2.1, 2.72).absarc(side * 1.98, 1.96, 0.76, side > 0 ? Math.PI * 0.47 : Math.PI * 0.53, side > 0 ? Math.PI * 1.62 : -Math.PI * 0.62, side < 0).bezierCurveTo(side * 3.2, 1.55, side * 4.2, 0.12, side * 5.6, 0).lineTo(side * 6.65, 0);
    add(deep(scroll, 0.55, 0.08), WOOD.trim, 0, top, -0.42);
    add(new CylinderGeometry(0.5, 0.56, 0.3, 32).rotateX(Math.PI / 2), METAL.brass, side * 1.98, top + 1.96, 0.24);
    add(new SphereGeometry(0.2, 20, 12), METAL.old, side * 1.98, top + 1.96, 0.42);
    add(box(0.95, 0.7, 0.95, 0.06, 3), WOOD.dark, side * 6.05, top + 0.32, -0.45);
    add(finial(), METAL.brass, side * 6.05, top + 0.66, -0.45);
  });
  add(box(1.05, 2.3, 0.95, 0.07, 3), WOOD.dark, 0, top + 1.1, -0.45);
  add(finial().scale(1.25, 1.25, 1.25), METAL.brass, 0, top + 2.24, -0.45);

  // the trunk under it, with the door
  steps([[4.5, 0.26], [5.2, 0.28], [5.95, 0.3], [6.35, 0.24]], -6.95, 3.2);
  const frame = new Shape([[-TRUNK, -14.85 + shorter], [TRUNK, -14.85 + shorter], [TRUNK, -6.4], [-TRUNK, -6.4]].map(([x, y]) => new Vector2(x, y)));
  frame.holes.push(new Path(arched(DOOR.half + 0.32, DOOR.low - 0.32, DOOR.arch, DOOR.top + 0.32).getPoints(40)));
  add(deep(frame, 0.3, 0.04), WOOD.body, 0, 0, -0.62);
  const leaf = arched(DOOR.half + 0.4, DOOR.low - 0.4, DOOR.arch, DOOR.top + 0.4);
  leaf.holes.push(new Path(arched(DOOR.half, DOOR.low, DOOR.arch, DOOR.top).getPoints(40)));
  add(deep(leaf, 0.26, 0.09), WOOD.trim, 0, 0, -0.32);
  both((side) => add(brick(0.4, 8.6 - shorter, 2.7), WOOD.dark, side * (TRUNK - 0.2), -10.6 + shorter / 2, -1.95));
  add(brick(TRUNK * 2, 8.8 - shorter, 0.2), WOOD.back, 0, -10.5 + shorter / 2, -3.3);
  add(brick(TRUNK * 2, 0.3, 2.6), WOOD.dark, 0, -14.7 + shorter, -2);
  add(new CylinderGeometry(0.16, 0.16, 0.2, 20).rotateX(Math.PI / 2), METAL.brass, DOOR.half + 0.2, -11 + shorter / 2, 0.04);
  // the foot
  const edge = steps([[TRUNK + 0.9, 0.24], [TRUNK + 0.5, 0.26]], -15.1 + shorter, 3.3);
  add(box(BASE * 2, 1.05, 3.8, 0.08, 3), WOOD.body, 0, FOOT + shorter + 0.35, -1.75);
  add(box(BASE * 2 - 1.2, 0.2, 0.2, 0.06, 3), WOOD.trim, 0, edge - 0.62, 0.14);

  // two weights, behind the pendulum
  both((side) => {
    add(turned([[0, -1.25], [0.12, -1.22], [0.42, -1.1], [0.46, -1], [0.46, 1], [0.42, 1.1], [0.12, 1.2], [0.1, 1.42], [0, 1.45]]), METAL.brass, side * 2.55, (side > 0 ? -10.9 : -9.6) + shorter * 0.3, -2.45);
    chainOf(to, [new Vector3(side * 2.55, (side > 0 ? -9.4 : -8.1) + shorter * 0.3, -2.45), new Vector3(side * 2.55, -5.6, -2.45)], 0.09, 0.028, 0.2, 6);
  });
  weld(all);

  const pendulum = put(to, new Group(), [0, 0, -1.55]);
  const disc = put(pendulum, new Group(), [0, -long, 0]);
  solid(pendulum, brick(0.2, long - dial, 0.08), WOOD.dark, [0, -(long + dial) / 2, 0]); // only what is under the dial, because the way into the clock is behind it
  solid(disc, new SphereGeometry(1.9, 72, 40).scale(1, 1, 0.17), brushed(METAL.gold));
  solid(disc, new TorusGeometry(1.88, 0.085, 12, 80), METAL.old);
  solid(disc, rod(0.09, 0.8, { fine: 12 }), METAL.brass, [0, -2.1, 0]);
  solid(disc, new SphereGeometry(0.17, 20, 14), METAL.brass, [0, -2.36, 0]);
  const boot = solid(disc, bootShape(false, 0.1), METAL.print, [0, 0, 0.3]); // it walks up, back to the dial
  boot.scale.set(1, 1, 0.6);
  boot.rotation.z = Math.PI / 2;

  const pane = put(to, new Mesh(new PlaneGeometry(DOOR.half * 2, DOOR.top - DOOR.low), new MeshStandardMaterial({ color: '#fff1da', metalness: 0, roughness: 0.03, transparent: true, opacity: 0.07, depthWrite: false, blending: AdditiveBlending, envMapIntensity: 1.6 })), [0, (DOOR.top + DOOR.low) / 2, -0.4]);
  pane.renderOrder = 5;
  const warm = halo(to, '#ffab52', 15, 0.17, [0, -11 + shorter / 2, 0.6]);
  warm.renderOrder = 3;

  const [small, shine] = [wheel(0.82, 5, 0.12), brushed(METAL.brass)];
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => {
    solid(to, new CylinderGeometry(0.95, 0.95, 0.06, 40).rotateX(Math.PI / 2), WOOD.dark, [x! * 4.62, y! * 4.68, -0.05]);
    return solid(to, small, shine, [x! * 4.62, y! * 4.68, 0]);
  });
  return { pendulum, corners, warm };
}
/** How far the pendulum is turned when it is `out`, from -1 to 1. */
export const leans = (out: number) => out * WIDE;
