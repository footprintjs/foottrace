/** Inside of the clock: first its large wheels, and then one frame for each step on the way back, on a chain, with the moment of that step in it. */
import { Color, DoubleSide, Group, InstancedMesh, Matrix4, MeshStandardMaterial, RingGeometry, TorusGeometry, Vector3, type BufferGeometry, type Camera, type Material, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, paint, put, solid, words } from '../../film/look.ts';
import { ease, win } from '../../film/math.ts';
import { AXIS, DEEP, FRAME, GATE, PLATE, ahead, evening, mist, sunk } from '../plan.ts';
import { NOW, VISITS } from '../script.ts';
import type { Told } from '../steps.ts';
import { SCENES } from './isles.ts';
import { METAL, brushed } from './metal.ts';
import { flakes } from './sky.ts';
import { banks, spiral, streaks } from './tunnel.ts';
import { STONE } from './stone.ts';
import { chainOf, frameShapes, marks, rim, wheel } from './works.ts';

export interface Flight { readonly eye: Camera; /** How fast it goes, 0..1. */ readonly pace: number; /** How large a pixel is, in radians. */ readonly px: number; readonly density: number }
export type Act = (t: number, clock: number, flight: Flight) => void;
/** The wheels at the beginning of the way, seen from its middle. Those with an `open` middle are around the way. */
const WHEELS: readonly { readonly x?: number; readonly y?: number; readonly z: number; readonly r: number; readonly open?: number; readonly goes: number; readonly of: keyof typeof METAL }[] = [
  { z: -4.2, r: 4.3, open: 3.3, goes: 1, of: 'brass' }, { x: -5.5, y: 3.1, z: -5.6, r: 2.7, goes: -1.6, of: 'rose' }, { x: 5.6, y: -2.7, z: -6.2, r: 2.9, goes: -1.5, of: 'old' },
  { z: -8.2, r: 5.4, open: 4.2, goes: -0.8, of: 'old' }, { x: 5.9, y: 3.7, z: -9.6, r: 2.5, goes: 1.8, of: 'brass' }, { x: -6, y: -3.1, z: -10.4, r: 3, goes: 1.5, of: 'steel' },
  { z: -13, r: 4.9, open: 3.8, goes: 0.9, of: 'rose' },
];
/** How far away something can still be seen in the haze. */
const SEEN = 74;

export function inside(to: Object3D, told: Told, { fine }: { readonly fine: boolean }): Act {
  const sky = spiral(to);
  const rush = streaks(to, fine ? 420 : 260);
  const mists = banks(to);
  const still = flakes(to, fine ? 2600 : 1500, [15, 13, 200], new Vector3(0, AXIS - 6.5, -104), { high: 0.05 });

  // the frames: all of them are drawn at once. The nearest is the last one, so that those behind the eye can be left out
  const at = VISITS.map(({ step }) => new Vector3(0, AXIS, DEEP[step]!));
  const { outer, brass } = frameShapes(fine ? 112 : 84, true);
  const places = at.map((spot) => new Matrix4().makeScale(FRAME.r, FRAME.r, FRAME.r).setPosition(spot)).reverse();
  const same = (shape: BufferGeometry, material: Material) => {
    const all = new InstancedMesh(shape, material, places.length);
    places.forEach((place, i) => all.setMatrixAt(i, place));
    all.frustumCulled = false;
    to.add(all);
    return all;
  };
  const frames = [same(outer, STONE.iron), same(brass, METAL.brass)];
  // a ring of pale enamel for the ten prints, as on the large dial
  const enamel = same(new RingGeometry(FRAME.open, 0.862, 128, 1).translate(0, 0, 0.03), new MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 0.4, side: DoubleSide }));
  VISITS.forEach(({ step }, i) => enamel.setColorAt(VISITS.length - 1 - i, new Color(step > NOW / 2 ? '#ecd9ae' : '#ecc9a2')));
  frames.push(enamel, same(mergeGeometries([FRAME.open, 0.848].map((r) => new TorusGeometry(r, 0.006, 5, 96).translate(0, 0, 0.036))), METAL.old));
  const set = marks(to, at.map((spot) => ({ at: spot.clone().setZ(spot.z + 0.085), r: 0.792 * FRAME.r, size: 0.158 })), { fine: false });

  // the chain goes from frame to frame. Between the two records there is none
  const bow = (z: number) => new Vector3(0, AXIS + FRAME.r * 1.5, z);
  const hangs = (from: Vector3, until: Vector3, low = 0.75) => { const mid = from.clone().lerp(until, 0.5); return [from, from.clone().lerp(until, 0.22).setY(from.y - low * 0.68), mid.setY(mid.y - low), from.clone().lerp(until, 0.78).setY(until.y - low * 0.68), until]; };
  // where a record begins or ends, the chain hangs loose beside its frame
  const loose = (from: Vector3, away: number, side: number) => ([[0, 0, 0], [0.8, -0.05, 0.4], [1.65, -0.62, 0.8], [2.28, -1.7, 1], [2.46, -2.9, 1], [2.44, -3.7, 1]] as const).map(([x, y, z]) => new Vector3(side * x, from.y + y, from.z + away * z));
  const chains = [[new Vector3(0, AXIS + FRAME.r * 1.5, GATE - 0.6), bow(DEEP[9]!)], [bow(DEEP[9]!), bow(DEEP[8]!)], [bow(DEEP[8]!), bow(DEEP[7]!)], [bow(DEEP[7]!), bow(DEEP[6]!)], [bow(DEEP[5]!), bow(DEEP[4]!)], [bow(DEEP[4]!), bow(DEEP[3]!)], [bow(DEEP[3]!), bow(DEEP[2]!)], [bow(DEEP[2]!), bow(DEEP[2]! - 20)]]
    .map(([from, until]) => ({ from: from!.z, until: until!.z, links: chainOf(to, hangs(from!, until!), 0.13, 0.036, 0.27, fine ? 8 : 6) }));
  for (const [z, away, side] of [[DEEP[6]!, 0.9, 1], [DEEP[5]!, 0.9, -1]] as const) chains.push({ from: z + 3, until: z - 3, links: chainOf(to, loose(bow(z), away, side), 0.13, 0.036, 0.27, fine ? 8 : 6) });

  // the large wheels, just behind the dial: we fly through the middle of the first ones, and beside the others
  const turns = WHEELS.map(({ x = 0, y = 0, z, r, open, goes, of }) => {
    const one = put(to, new Group(), [x, AXIS + y, z]);
    solid(one, open ? rim(open, r, 0.34) : wheel(r, 6, 0.3), brushed(METAL[of]));
    return { one, goes, z };
  });

  // each step: its name on a plate, and its moment
  const moments = VISITS.map(({ step }) => {
    const all = put(to, new Group(), [0, AXIS, DEEP[step]!]);
    const plate = put(all, new Group(), [0, -PLATE.below, PLATE.before]);
    const { name } = told.steps[step - 1]!;
    const word = words(plate, name, 0.235, [0, 0, 0.06], { color: '#ffe9bf', weight: 700 });
    solid(plate, box(word.wide + 0.42, PLATE.high, 0.06, 0.14), METAL.brass, [0, 0, -0.03], false);
    solid(plate, box(word.wide + 0.33, 0.35, 0.05, 0.11), paint('#2a1208'), [0, 0, 0.02], false);
    const scene = put(all, new Group(), [0, 0, 0.35]);
    return { step, all, scene, z: DEEP[step]!, moves: SCENES[step]!(scene, told) };
  });

  return (t, clock, { eye, pace, px, density }) => {
    const [eve, thick, z] = [evening(t), mist(t), eye.position.z];
    sky(eye, { eve, much: 0.72 + pace * 0.75, mist: thick, clock, px });
    rush(pace, eve);
    mists(z);
    still(6 + t * 0.35, density, 0.85);
    for (const all of frames) all.count = ahead(z);
    for (const { one, goes, z: at } of turns) { one.visible = at < z + 0.5 && z - at < SEEN; one.rotation.z = goes * (clock * 0.1 + t * 1.6); }
    for (const { from, until, links } of chains) links.visible = until < z + 1 && from > z - SEEN;
    for (const { step, all, scene, z: deep, moves } of moments) {
      const far = z - deep;
      all.visible = far > -3 && far < SEEN;
      if (!all.visible) continue;
      const down = sunk(step, t);
      // it is not there before its frame is near, so nothing stands between us and the way
      const near = 1 - ease.inOut(win(40, 58, far));
      scene.visible = down < 0.99 && near > 0.01;
      scene.position.y = -7 * down;
      scene.scale.setScalar(Math.max(0.001, near));
      moves(clock);
    }
    VISITS.forEach(({ at: from, goes, step }, i) => { for (let n = 1; n <= NOW; n++) set(i, n, 1, n === step ? 0.35 + 0.65 * ease.out(win(from - 0.2, from, t)) * (1 - 0.4 * win(goes, goes + 0.3, t)) : told.steps[n - 1]!.behind && n > step ? 0.24 : 0); });
  };
}
