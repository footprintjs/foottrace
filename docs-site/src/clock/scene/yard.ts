/** The yard around the clock: snow, ten prints that lead to the sled, Mia, a lamp, and the chain of the clock. */
import { CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, PointLight, Quaternion, SphereGeometry, TorusGeometry, Vector3, CatmullRomCurve3, type Object3D } from 'three';
import { brick, halo, lamp, paint, put, rod, solid, weld } from '../../film/look.ts';
import { clamp, during, ease, noise, win } from '../../film/math.ts';
import { MIA } from '../../home-film/plan.ts';
import * as old from '../../home-film/plan.ts';
import { miaOf } from '../../home-film/scene/mia.ts';
import { board, pop, size } from '../../home-film/scene/stage.ts';
import { theSled } from '../../home-film/scene/things.ts';
import { CLOCK, dawn, frost, light } from '../plan.ts';
import { NOW, T } from '../script.ts';
import type { Told } from '../steps.ts';
import type { Act } from './clock.ts';
import { METAL } from './metal.ts';
import { prints, snowy, type Print } from './snow.ts';

/** How high the snow lies: flat where something stands, and in soft hills behind the clock. */
export function high(x: number, z: number) {
  const flat = clamp(1.5 - Math.hypot(x * 0.55, z - 2) / 9);
  return (noise(x / 13 + 3, z / 11 + 8) - 0.5) * 3 * (1 - flat * 0.92) + (noise(x / 4.5 + 40, z / 5 + 11) - 0.5) * 0.3 + Math.max(0, -z - 6) * 0.085 + Math.exp(-((x / 5.2) ** 2) - ((z - 0.2) / 1.5) ** 2) * 0.55;
}
const steep = (x: number, z: number) => new Vector3(high(x - 0.4, z) - high(x + 0.4, z), 0.8, high(x, z - 0.4) - high(x, z + 0.4)).normalize();

/** Where Mia and the sled stand, and how large they are beside the clock. */
export const [GIRL, SLED, SMALL] = [{ x: 3.75, z: 6.2 }, { x: 6.5, z: 5.2 }, 0.7] as const;
/** The ten prints come from the left and end at the sled. */
const WALK: readonly (readonly [x: number, z: number])[] = [[-14.6, 8.6], [-12.4, 7.5], [-10.4, 7.35], [-8.5, 6.4], [-6.6, 6.5], [-4.7, 5.75], [-2.8, 6.0], [-0.9, 5.35], [1.0, 5.55], [2.6, 4.75]];
const TRACKS: readonly Print[] = WALK.map(([x, z], i) => {
  const [[ax, az], [bx, bz]] = [WALK[Math.max(0, i - 1)]!, WALK[Math.min(WALK.length - 1, i + 1)]!];
  return { x, y: high(x, z), z, turn: Math.atan2(-(bz - az), bx - ax), left: i % 2 === 0, size: 0.72, up: steep(x, z) };
});

function ground(to: Object3D) {
  const shape = new PlaneGeometry(2, 2, 200, 130).rotateX(-Math.PI / 2);
  const spots = shape.attributes.position!;
  for (let i = 0; i < spots.count; i++) {
    const [u, v] = [spots.getX(i), spots.getZ(i)];
    const [x, z] = [24 * u + 150 * u ** 5, 3 + 15 * v + (v < 0 ? 150 : 26) * v ** 5];
    spots.setXYZ(i, x, high(x, z), z);
  }
  shape.computeVertexNormals();
  put(to, new Mesh(shape, snowy())).receiveShadow = true;
}

/** Links of a chain along a line. */
export function chain(to: Object3D, points: readonly Vector3[], link: number, thick: number, every: number, fine = 10): InstancedMesh {
  const line = new CatmullRomCurve3([...points], false, 'centripetal');
  const many = Math.floor(line.getLength() / every);
  const one = new InstancedMesh(new TorusGeometry(link, thick, fine > 8 ? 9 : 6, fine * 2).scale(1.35, 1, 1), METAL.brass, many + 1);
  const [x, turn] = [new Vector3(1, 0, 0), new Quaternion()];
  for (let i = 0; i <= many; i++) {
    const u = i / many;
    turn.setFromUnitVectors(x, line.getTangentAt(u));
    turn.multiply(new Quaternion().setFromAxisAngle(x, (i % 2) * (Math.PI / 2) + 0.4));
    one.setMatrixAt(i, new Matrix4().compose(line.getPointAt(u), turn, new Vector3(1, 1, 1)));
  }
  one.castShadow = one.receiveShadow = true;
  one.frustumCulled = false;
  to.add(one);
  return one;
}

export function yard(to: Object3D, { steps }: Told): Act {
  ground(to);
  const set = prints(to, TRACKS);

  // the figures were made for a larger yard, so they are set into a smaller one of their own
  const place = (x: number, z: number, from: { x: number; z: number }) => put(to, new Group(), [x - from.x * SMALL, high(x, z) - old.high(from.x, from.z) * SMALL, z - from.z * SMALL]);
  const girl = place(GIRL.x, GIRL.z, MIA);
  girl.scale.setScalar(SMALL);
  const mia = miaOf(girl);
  const says = [['I live in the South.', 'Why North?'], ['Now I know why.']].map((lines) => board(girl, lines, [MIA.x - 0.2, old.high(MIA.x, MIA.z) + 3.5, MIA.z], { tail: 0.2, high: 0.46 }));
  const cart = place(SLED.x, SLED.z, { x: 0, z: 0 });
  cart.scale.setScalar(SMALL);
  theSled(cart, { x: 0, z: 0, turn: -0.35 }, 'NORTH');

  // a lamp on a post, so that there is warm light where they stand
  const post = put(to, new Group(), [5.35, high(5.35, 4.1), 4.1]);
  solid(post, rod(0.045, 2.5, { fine: 10 }), paint('#5a3a2a'), [0, 1.15, 0]);
  solid(post, brick(0.62, 0.05, 0.05), paint('#5a3a2a'), [0.24, 2.34, 0]);
  weld(post);
  const [glass, light_] = [lamp('#ffcf7a', 2.2), new PointLight('#ffa54a', 26, 11, 1.7)];
  solid(post, new CylinderGeometry(0.11, 0.14, 0.28, 16), glass, [0.5, 2.1, 0], false);
  solid(post, new SphereGeometry(0.15, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), METAL.old, [0.5, 2.23, 0], false);
  put(post, light_, [0.5, 1.95, 0.5]);
  const shine = halo(post, '#ffab4a', 3.4, 0.6, [0.5, 2.1, 0.1]);

  // the chain falls over the shoulder of the clock, and lies in the snow
  const { y, r } = CLOCK;
  const lies = (x: number, z: number, over = 0.09) => new Vector3(x, high(x, z) + over, z);
  chain(to, [new Vector3(0.3, y + r * 1.5, 0.12), new Vector3(1.6, y + r * 1.27, 0.05), new Vector3(3.6, y + r * 0.93, 0), new Vector3(5.45, y + r * 0.46, 0), new Vector3(6.05, y - 0.2, 0.05), new Vector3(6.1, 2.4, 0.15), lies(6.5, 0.35, 0.3), lies(7.7, 1.3), lies(8.9, 2.7), lies(8.6, 4.6), lies(9.7, 6.4), lies(12, 7.2), lies(15, 6.6)], 0.2, 0.055, 0.42);

  return (t, clock) => {
    const wind = frost(t);
    const day = dawn(t);
    steps.forEach(({ behind }, i) => { const there = 1 - ease.inOut(win(0.05 + i * 0.05, 0.5 + i * 0.05, wind)); set(i, there, there * light(i + 1, t, behind) * (0.94 + 0.06 * Math.sin(clock * 1.3 + i * 1.7))); });
    const glad = ease.inOut(win(T.glad - 0.14, T.glad, t));
    mia({ there: 1, glad, shrugs: during(t, T.asks, T.asked, 0.14), jumps: win(T.glad - 0.08, T.glad + 0.12, t), speaks: during(t, T.asks, T.asks + 0.3, 0.05) > 0.5 }, clock);
    size(says[0]!, pop(t * 4, T.asks * 4, T.asked * 4));
    size(says[1]!, pop(t * 4, (T.glad - 0.08) * 4));
    const flame = 0.94 + 0.06 * Math.sin(clock * 7.3) * Math.sin(clock * 3.1);
    light_.intensity = 26 * flame * (1 - day * 0.6);
    shine.material.opacity = 0.6 * flame * (1 - day * 0.5);
  };
}
