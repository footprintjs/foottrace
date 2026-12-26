/** Inside of the clock: one watch for each step on the way back, on a chain, and the moment of that step in it. */
import { Color, DoubleSide, Group, InstancedMesh, Matrix4, MeshStandardMaterial, RingGeometry, TorusGeometry, Vector3, type BufferGeometry, type Camera, type Material, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, paint, put, solid, words } from '../../film/look.ts';
import { ease, win } from '../../film/math.ts';
import { AXIS, DEEP, GATE, PLATE, WATCH, evening, mist, sunk } from '../plan.ts';
import { NOW, VISITS } from '../script.ts';
import type { Told } from '../steps.ts';
import { SCENES } from './isles.ts';
import { METAL } from './metal.ts';
import { flakes } from './sky.ts';
import { banks, spiral, streaks } from './tunnel.ts';
import { caseShapes, marks } from './watch.ts';
import { chain } from './yard.ts';

export interface Flight { readonly eye: Camera; /** How fast it goes, 0..1. */ readonly pace: number; /** How large a pixel is, in radians. */ readonly px: number; readonly density: number }
export type Act = (t: number, clock: number, flight: Flight) => void;
/** How far away something can still be seen in the haze. */
const SEEN = 74;

export function inside(to: Object3D, told: Told, { fine }: { readonly fine: boolean }): Act {
  const sky = spiral(to);
  const rush = streaks(to, fine ? 420 : 260);
  const mists = banks(to);
  const still = flakes(to, fine ? 2600 : 1500, [15, 13, 200], new Vector3(0, AXIS - 6.5, -104), { high: 0.05 });

  // the watches: all cases are drawn at once. The nearest is the last one, so that those behind the eye can be left out
  const at = VISITS.map(({ step }) => new Vector3(0, AXIS, DEEP[step]!));
  const { polished, side } = caseShapes(fine ? 112 : 84);
  const places = at.map((spot) => new Matrix4().makeScale(WATCH.r, WATCH.r, WATCH.r).setPosition(spot)).reverse();
  const same = (shape: BufferGeometry, material: Material) => {
    const all = new InstancedMesh(shape, material, places.length);
    places.forEach((place, i) => all.setMatrixAt(i, place));
    all.frustumCulled = false;
    to.add(all);
    return all;
  };
  const cases = [same(polished, METAL.brass), same(side, METAL.old)];
  // a ring of enamel for the ten prints. That of the evening is rose, as on the large dial
  const enamel = same(new RingGeometry(WATCH.open, 0.862, 128, 1).translate(0, 0, 0.03), new MeshStandardMaterial({ color: '#ffffff', metalness: 0.35, roughness: 0.34, side: DoubleSide }));
  VISITS.forEach(({ step }, i) => enamel.setColorAt(VISITS.length - 1 - i, new Color(step > NOW / 2 ? '#13246e' : '#5c1f49')));
  cases.push(enamel, same(mergeGeometries([WATCH.open, 0.848].map((r) => new TorusGeometry(r, 0.006, 5, 96).translate(0, 0, 0.036))), METAL.gold));
  const set = marks(to, at.map((spot) => ({ at: spot.clone().setZ(spot.z + 0.085), r: 0.792 * WATCH.r, size: 0.158 })), { metal: METAL.old, fine: false });

  // the chain goes from watch to watch. Between the two records there is none
  const bow = (z: number) => new Vector3(0, AXIS + WATCH.r * 1.5, z);
  const hangs = (from: Vector3, until: Vector3, low = 0.75) => { const mid = from.clone().lerp(until, 0.5); return [from, from.clone().lerp(until, 0.22).setY(from.y - low * 0.68), mid.setY(mid.y - low), from.clone().lerp(until, 0.78).setY(until.y - low * 0.68), until]; };
  // where a record begins or ends, the chain hangs loose beside its watch
  const loose = (from: Vector3, away: number, side: number) => ([[0, 0, 0], [0.8, -0.05, 0.4], [1.65, -0.62, 0.8], [2.28, -1.7, 1], [2.46, -2.9, 1], [2.44, -3.7, 1]] as const).map(([x, y, z]) => new Vector3(side * x, from.y + y, from.z + away * z));
  const chains = [[new Vector3(0, AXIS + WATCH.r * 1.5, GATE - 0.6), bow(DEEP[9]!)], [bow(DEEP[9]!), bow(DEEP[8]!)], [bow(DEEP[8]!), bow(DEEP[7]!)], [bow(DEEP[7]!), bow(DEEP[6]!)], [bow(DEEP[5]!), bow(DEEP[4]!)], [bow(DEEP[4]!), bow(DEEP[3]!)], [bow(DEEP[3]!), bow(DEEP[2]!)], [bow(DEEP[2]!), bow(DEEP[2]! - 20)]]
    .map(([from, until]) => ({ from: from!.z, until: until!.z, links: chain(to, hangs(from!, until!), 0.13, 0.036, 0.27, fine ? 8 : 6) }));
  for (const [z, away, side] of [[DEEP[6]!, 0.9, 1], [DEEP[5]!, 0.9, -1]] as const) chains.push({ from: z + 3, until: z - 3, links: chain(to, loose(bow(z), away, side), 0.13, 0.036, 0.27, fine ? 8 : 6) });

  // each step: its name on a plate, and its moment
  const moments = VISITS.map(({ step }) => {
    const all = put(to, new Group(), [0, AXIS, DEEP[step]!]);
    const plate = put(all, new Group(), [0, -PLATE.below, PLATE.before]);
    const { name } = told.steps[step - 1]!;
    const word = words(plate, name, 0.235, [0, 0, 0.06], { color: '#ffe9bf', weight: 700 });
    solid(plate, box(word.wide + 0.42, PLATE.high, 0.06, 0.14), METAL.brass, [0, 0, -0.03], false);
    solid(plate, box(word.wide + 0.33, 0.35, 0.05, 0.11), paint('#0c1440'), [0, 0, 0.02], false);
    const scene = put(all, new Group(), [0, 0, 0.35]);
    return { step, all, scene, z: DEEP[step]!, moves: SCENES[step]!(scene, told) };
  });

  return (t, clock, { eye, pace, px, density }) => {
    const [eve, thick, z] = [evening(t), mist(t), eye.position.z];
    sky(eye, { eve, much: 0.72 + pace * 0.75, mist: thick, clock, px });
    rush(pace, eve);
    mists(z);
    still(6 + t * 0.35, density, 0.85);
    const ahead = at.filter((spot) => spot.z < z + 1).length;
    for (const all of cases) all.count = ahead;
    for (const { from, until, links } of chains) links.visible = until < z + 1 && from > z - SEEN;
    for (const { step, all, scene, z: deep, moves } of moments) {
      const far = z - deep;
      all.visible = far > -3 && far < SEEN;
      if (!all.visible) continue;
      const down = sunk(step, t);
      // it is not there before its watch is near, so nothing stands between us and the way
      const near = 1 - ease.inOut(win(40, 58, far));
      scene.visible = down < 0.99 && near > 0.01;
      scene.position.y = -7 * down;
      scene.scale.setScalar(Math.max(0.001, near));
      moves(clock);
    }
    VISITS.forEach(({ at: from, goes, step }, i) => { for (let n = 1; n <= NOW; n++) set(i, n, 1, n === step ? 0.35 + 0.65 * ease.out(win(from - 0.2, from, t)) * (1 - 0.4 * win(goes, goes + 0.3, t)) : told.steps[n - 1]!.behind && n > step ? 0.24 : 0); });
  };
}
