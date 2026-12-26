/** The large old clock in the snow. Its dial has ten prints in the place of hours. When its hand goes back, the dial opens behind the hand, and its wheels and the way into the past can be seen. */
import { AdditiveBlending, CircleGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, PointLight, Shape, SphereGeometry, Vector3, type Object3D } from 'three';
import { box, halo, paint, put, rod, solid, tube, weld, words, type V } from '../../film/look.ts';
import { ease, win } from '../../film/math.ts';
import { AXIS, CLOCK, GATE, frost, light, swings, turned } from '../plan.ts';
import { NOW, T } from '../script.ts';
import type { Told } from '../steps.ts';
import { caseOf, leans } from './case.ts';
import { GLASS, dialOf } from './dial.ts';
import { METAL, brushed } from './metal.ts';
import { WOOD } from './wood.ts';
import { frameShapes, handShape, joined, marks, meshOf, wheel } from './works.ts';

/** It is built around a dial with this radius, and then made as large as the plan says. */
const R = 5.4;
const SIZE = CLOCK.r / R;
/** The dial ends under its frame. */
const DIAL = R * 0.86;
const INK = '#3d1b0a';
export type Act = (t: number, clock: number) => void;

/** Where the wheels stand, how large they are, and how fast each one goes. They leave the way below the hands free. */
const WHEELS: readonly { readonly x: number; readonly y: number; readonly z: number; readonly r: number; readonly arms: number; readonly goes: number; /** How far it moves to its side when the way in opens. */ readonly aside?: number; readonly of: keyof typeof METAL }[] = [
  { x: -1.75, y: 1.7, z: -0.92, r: 2.15, arms: 5, goes: 1, of: 'brass' },
  { x: 2.0, y: 1.85, z: -0.66, r: 1.6, arms: 6, goes: -1.35, of: 'rose' },
  { x: 0.4, y: 3.3, z: -0.44, r: 0.92, arms: 4, goes: 2.4, of: 'steel' },
  { x: -3.42, y: -0.85, z: -0.62, r: 1.02, arms: 4, goes: -2.1, of: 'rose' },
  { x: 3.3, y: -0.7, z: -0.94, r: 1.16, arms: 5, goes: 1.9, of: 'brass' },
  { x: -2.7, y: -2.75, z: -0.9, r: 0.66, arms: 4, goes: 3.3, of: 'steel' },
  { x: 2.95, y: -2.5, z: -0.6, r: 0.62, arms: 4, goes: -3.6, of: 'old' },
  { x: -0.95, y: -1.25, z: -0.78, r: 1.3, arms: 5, goes: -1.7, aside: -2.9, of: 'old' },
  { x: 1.32, y: -1.62, z: -0.98, r: 1.18, arms: 5, goes: 1.8, aside: 2.6, of: 'brass' },
];

export interface Clock {
  readonly act: Act;
  /** For a picture of a part of it: the hands, the snow on it, the light in its air, and what sets the light of each mark. */
  readonly parts: { readonly hands: Object3D; readonly small: Object3D; readonly thin: Object3D; readonly snow: Object3D; readonly glass: Object3D; readonly pendulum: Object3D; readonly lights: readonly Object3D[]; readonly mark: (step: number, light: number) => void };
}
export function clock(to: Object3D, { steps }: Told, { fine, shorter }: { readonly fine: boolean; readonly shorter?: number }): Clock {
  const all = put(to, new Group(), [0, CLOCK.y, 0]);
  all.scale.setScalar(SIZE);
  const { pendulum, corners, warm } = caseOf(all, DIAL + 0.12, shorter);
  const { wood, brass } = frameShapes(fine ? 160 : 112);
  meshOf(all, wood.scale(R, R, R), WOOD.ring);
  meshOf(all, brass.scale(R, R, R), METAL.black);

  const { panes, uniforms, room } = dialOf(all, R);
  const set = marks(all, [{ at: new Vector3(0, 0, 0.13), r: R * GLASS.marks, size: 0.72 }], { metal: METAL.black });

  // the hands. The large one points at the step, and the thin one only goes round
  const hands = put(all, new Group(), [0, 0, 0.3]);
  const small = put(hands, new Group());
  // each hand is dark on the pale dial, and has an edge of gold, so that it can be seen before the dark inside too
  const twice = (hand: Object3D, long: number, wide: number) => { meshOf(hand, handShape(long, wide), METAL.gold); const inner = meshOf(hand, handShape(long * 0.965, wide * 0.72), METAL.iron, false); inner.position.z = wide * 0.24; };
  twice(small, R * 0.35, 0.26);
  const large = put(hands, new Group(), [0, 0, 0.12]);
  twice(large, R * 0.52, 0.24);
  const thin = put(hands, new Group(), [0, 0, 0.26]);
  const ember = new MeshLambertMaterial({ color: '#d2461a', emissive: '#c2340c', emissiveIntensity: 0.6 });
  solid(thin, joined(rod(0.022, R * 0.86, { fine: 8 }).translate(0, R * 0.25, 0), new CylinderGeometry(0.12, 0.12, 0.04, 20).rotateX(Math.PI / 2).translate(0, -R * 0.12, 0)), ember);
  solid(hands, joined(new CylinderGeometry(0.26, 0.3, 0.42, 32).rotateX(Math.PI / 2).translate(0, 0, 0.08), new SphereGeometry(0.2, 24, 12).scale(1, 1, 0.55).translate(0, 0, 0.3)), METAL.brass);

  // what is behind the dial: three arms that hold the hands, and the wheels
  const inside = put(all, new Group());
  const arms = put(inside, new Group(), [0, 0, -0.22]);
  for (const a of [90, 207, 333]) {
    const [x, y] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
    solid(arms, tube([[0, 0, 0], [x * R * 0.3 - y * 0.18, y * R * 0.3 + x * 0.18, 0], [x * R * 0.6 + y * 0.14, y * R * 0.6 - x * 0.14, 0], [x * R * 0.87, y * R * 0.87, 0]], 0.15, 24, 10), METAL.old);
  }
  solid(arms, new CylinderGeometry(0.5, 0.5, 0.26, 40).rotateX(Math.PI / 2), METAL.brass);
  weld(arms);
  const polished_ = new Map(WHEELS.map(({ of }) => [of, brushed(METAL[of])]));
  const wheels = WHEELS.map(({ x, y, z, r, arms: many, goes, aside = 0, of }) => {
    const one = put(inside, new Group(), [x, y, z]);
    meshOf(one, wheel(r, many), polished_.get(of)!);
    return { one, goes, x, aside };
  });
  const lamp = new PointLight('#ffb35a', 0, 9, 1.4);
  lamp.position.set(0, -0.4, -0.1);
  all.add(lamp); // it is always there, only without light: a new lamp would mean that every material has to be prepared again
  const beam = halo(all, '#ffb45c', 13, 0, [0, (AXIS - CLOCK.y) / SIZE + 0.9, 0.2]);
  beam.renderOrder = 3;

  const gate = new Mesh(new CircleGeometry((DIAL + 0.1) * SIZE, 96), new MeshBasicMaterial({ colorWrite: false }));
  gate.position.set(0, CLOCK.y, GATE);
  gate.renderOrder = -100;
  to.add(gate);

  // a curved glass over all of it
  const glass = new Mesh(new SphereGeometry(R * 2.4, 48, 12, 0, Math.PI * 2, 0, Math.asin(DIAL / (R * 2.4))).rotateX(Math.PI / 2).translate(0, 0, -Math.sqrt((R * 2.4) ** 2 - DIAL ** 2) + 0.42), new MeshStandardMaterial({ color: '#ffe9cc', metalness: 0, roughness: 0.04, transparent: true, opacity: 0.1, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, envMapIntensity: 1.5 }));
  glass.renderOrder = 5;
  all.add(glass);

  // snow lies on it, and at its foot
  const cap: readonly (readonly [V, V])[] = [
    [[4.6, 7.42, -0.5], [1.05, 0.2, 0.6]], [[-4.75, 7.36, -0.5], [0.95, 0.18, 0.6]], [[2.5, 9.26, -0.3], [0.8, 0.2, 0.42]], [[-2.45, 9.28, -0.3], [0.85, 0.2, 0.42]], [[6.05, 7.74, -0.45], [0.5, 0.15, 0.5]], [[-6.05, 7.74, -0.45], [0.5, 0.15, 0.5]], [[0, 8.76, -0.4], [0.56, 0.15, 0.5]],
    [[-2.3, -14.92, 0.02], [1.9, 0.16, 0.36]], [[3, -14.92, 0], [1.5, 0.14, 0.36]], [[5.05, -14.8, -0.4], [0.5, 0.18, 0.7]], [[-5, -14.8, -0.4], [0.6, 0.2, 0.7]],
  ];
  const white = put(all, new Group());
  for (const [at, [w, h, d]] of cap) {
    const lump = solid(white, new SphereGeometry(1, 22, 14), paint('#f7efe0'), at);
    lump.scale.set(w, h, d);
    lump.rotation.z = at[1] > 9 ? -Math.sign(at[0]) * 0.3 : 0; // on the scrolls it lies a little to the side
  }
  // and along the lower edge of the round frame, thick in the middle and thin at its ends
  const [far, up, end] = [R * 0.905, R * 0.085, 0.36];
  const drift = new Shape().absarc(0, 0, far, Math.PI + end, -end, false);
  const over = Math.hypot(far * Math.cos(end), far * Math.sin(end) + up);
  const ends = Math.atan2(far * Math.sin(end) + up, far * Math.cos(end));
  drift.absarc(0, up, over, -ends, Math.PI + ends, true);
  const lies = solid(white, new ExtrudeGeometry(drift, { depth: 0.2, bevelSize: 0.06, bevelThickness: 0.16, bevelSegments: 5, curveSegments: 70 }), paint('#f7efe0'), [0, 0, 0.42]);
  lies.rotation.z = 0.1;
  weld(white);

  let sheen = 0;
  const act: Act = (t, clock) => {
    const open = turned(t);
    const cold = frost(t);
    const near = 1 - win(T.dives, T.dives + 0.3, t) + win(T.home - 0.2, T.home, t);
    uniforms.open.value = open < 0.0005 ? 0 : open;
    uniforms.ice.value = cold;
    uniforms.sheen.value = sheen = 0.7 + Math.sin(t * 1.9) * 0.55 + Math.sin(clock * 0.21) * 0.08;
    uniforms.glow.value = 1;
    pendulum.rotation.z = leans(swings(t, clock));
    corners.forEach((one, i) => { one.rotation.z = (i % 2 ? -1 : 1) * (clock * 0.12 + open * Math.PI * 3); });
    panes.visible = open < 0.9995;
    room.material.opacity = 1 - win(0, 0.3, open);
    room.visible = open < 0.3;
    steps.forEach(({ behind }, i) => { const much = 1 - ease.inOut(win(0.35, 0.8, cold)); set(0, i + 1, much, much * light(i + 1, t, behind)); });
    // back is against the way of a clock
    const back = open * Math.PI * 2;
    large.rotation.z = back;
    small.rotation.z = Math.PI * 0.32 + back / NOW;
    const second = Math.floor(clock);
    const ticks = (((second + ease.back(win(0, 0.22, clock - second))) / 60 + 0.35) % 1) * Math.PI * 2;
    thin.rotation.z = -ticks * (1 - ease.inOut(win(0.3, 0.95, open))); // it stands up with the others, so that the way in is free
    thin.visible = cold < 0.5;
    gate.visible = open > 0.0005;
    wheels.forEach(({ one, goes, x, aside }) => { one.position.x = x + aside * ease.inOut(win(0.08, 0.7, open)); one.rotation.z = goes * (back * 0.9 + t * 0.35 + clock * 0.06); });
    lamp.intensity = 20 + 26 * ease.out(win(0, 0.4, open));
    beam.material.opacity = 0.34 * ease.inOut(win(0.1, 0.9, open)) * near;
    beam.visible = beam.material.opacity > 0.01;
    glass.visible = open < 0.6;
    glass.material.opacity = 0.1 * (1 - win(0, 0.5, open)) * (1 - cold * 0.7);
  };
  return { act, parts: { hands, small, thin, snow: white, glass, pendulum, lights: [warm, beam], mark: (step, light) => set(0, step, 1, light) } };
}
