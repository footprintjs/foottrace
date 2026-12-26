/** The large clock in the snow. Its dial has ten prints in the place of hours. When its hand goes back, the dial opens behind the hand, and its wheels and the way into the past can be seen. */
import { AdditiveBlending, CircleGeometry, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, PointLight, Quaternion, SphereGeometry, TorusGeometry, Vector3, type Object3D } from 'three';
import { box, halo, paint, put, rod, solid, tube, weld, words, type V } from '../../film/look.ts';
import { ease, win } from '../../film/math.ts';
import { AXIS, CLOCK, GATE, frost, light, turned } from '../plan.ts';
import { NOW, T } from '../script.ts';
import type { Told } from '../steps.ts';
import { METAL, brushed } from './metal.ts';
import { caseShapes, handShape, joined, marks, meshOf, wheel } from './watch.ts';

const { r: R, y: Y } = CLOCK;
/** The dial ends under the ring of the case. */
const DIAL = R * 0.86;
export type Act = (t: number, clock: number) => void;

/** Dark enamel: the evening to the right, the night to the left, and light that moves over it like on a polished sun. */
function enamel() {
  const uniforms = { open: { value: 0 }, ice: { value: 0 }, sheen: { value: 0 }, glow: { value: 0 } };
  const material = new MeshStandardMaterial({ color: '#ffffff', metalness: 0.3, roughness: 0.4, envMapIntensity: 0.5 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vD;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvD = position.xy / ${DIAL.toFixed(3)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vD; uniform float open, ice, sheen, glow;
float dh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float dn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(dh(i), dh(i + vec2(1, 0)), f.x), mix(dh(i + vec2(0, 1)), dh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float rr = length(vD), aa = atan(vD.x, vD.y), turn = fract(aa / 6.2831853 + 1.);
if (open > 0. && turn > 1. - open) discard;
float eve = smoothstep(-.05, .05, vD.x);
vec3 night = mix(vec3(.020, .050, .26), vec3(.004, .010, .075), smoothstep(.1, 1., rr)), dusk = mix(vec3(.22, .040, .13), vec3(.062, .010, .062), smoothstep(.1, 1., rr));
float fine = .72 + .28 * dn(vec2(aa * 90., 3.));
float rays = pow(abs(cos(aa - sheen)), 22.) + .5 * pow(abs(cos(aa - sheen - 1.25)), 34.);
// ice grows from the edge to the middle, in long thin needles
float grow = ice * 1.7 - (1. - rr) * .85;
float bend = dn(vD * 4.5) * 1.7 + dn(vD * 11.) * .5;
float long_ = 1. - abs(2. * dn(vec2(aa * 7. + bend, rr * 2.1 + 3.)) - 1.), fern = 1. - abs(2. * dn(vec2(aa * 23. + bend * 3.4, rr * 7. - abs(fract(aa * 7. + bend) - .5) * 5.)) - 1.), dust = dn(vD * 60.);
float ferns = long_ * long_ * long_ * .3 + fern * fern * fern * .34 + dn(vD * 3.4 + 5.) * .3 + dust * .12;
float frosty = smoothstep(-.05, .62, grow - .42 + ferns * .6) * step(.001, ice);
vec3 snowy = mix(vec3(.30, .42, .70), vec3(.84, .92, 1.), smoothstep(.1, .66, ferns));
diffuseColor.rgb = mix(mix(night, dusk, eve) * fine, snowy, frosty * .96);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .95, frosty);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0., frosty);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += (mix(vec3(.07, .16, .62), vec3(.55, .16, .24), eve) * rays * fine * smoothstep(.04, .5, rr) * .42 + mix(vec3(.010, .026, .13), vec3(.075, .016, .052), eve) * .8) * (1. - frosty) * glow;
totalEmissiveRadiance += snowy * frosty * .07;
totalEmissiveRadiance += vec3(1., .62, .18) * exp(-(1. - open - turn) * 6.2831853 * rr * 16.) * step(.001, open) * 1.6;`);
  };
  return { material, uniforms };
}

/** Where the wheels stand, how large they are, and how fast each one goes. They leave the way below the hands free. */
const WHEELS: readonly { readonly x: number; readonly y: number; readonly z: number; readonly r: number; readonly arms: number; readonly goes: number; readonly of: keyof typeof METAL }[] = [
  { x: -1.75, y: 1.7, z: -0.92, r: 2.15, arms: 5, goes: 1, of: 'brass' },
  { x: 2.0, y: 1.85, z: -0.66, r: 1.6, arms: 6, goes: -1.35, of: 'rose' },
  { x: 0.4, y: 3.3, z: -0.44, r: 0.92, arms: 4, goes: 2.4, of: 'steel' },
  { x: -3.42, y: -0.85, z: -0.62, r: 1.02, arms: 4, goes: -2.1, of: 'rose' },
  { x: 3.3, y: -0.7, z: -0.94, r: 1.16, arms: 5, goes: 1.9, of: 'brass' },
  { x: -2.7, y: -2.75, z: -0.9, r: 0.66, arms: 4, goes: 3.3, of: 'steel' },
  { x: 2.95, y: -2.5, z: -0.6, r: 0.62, arms: 4, goes: -3.6, of: 'old' },
];

export interface Clock {
  readonly act: Act;
  /** For a picture of a part of it: the hands, the snow on it, and what sets the light of each mark. */
  readonly parts: { readonly hands: Object3D; readonly small: Object3D; readonly thin: Object3D; readonly snow: Object3D; readonly glass: Object3D; readonly mark: (step: number, light: number) => void };
}
export function clock(to: Object3D, { steps }: Told, { fine }: { readonly fine: boolean }): Clock {
  const all = put(to, new Group(), [0, Y, 0]);
  const { polished, side } = caseShapes(fine ? 160 : 112);
  for (const shape of [polished, side]) shape.scale(R, R, R);
  meshOf(all, polished, METAL.brass);
  meshOf(all, side, METAL.old);

  const { material, uniforms } = enamel();
  const dial = new Mesh(new CircleGeometry(DIAL, 160), material);
  dial.receiveShadow = true;
  put(all, dial, [0, 0, 0.12]);
  // a fine scale around the prints: sixty short lines, and a ring on each side of them
  const scale = put(all, new Group(), [0, 0, 0.13]);
  const lines = new InstancedMesh(box(0.035, 0.2, 0.02, 0.01, 1), METAL.gold, 60);
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const long = i % 6 ? 0.62 : 1.25;
    lines.setMatrixAt(i, new Matrix4().compose(new Vector3(Math.sin(a) * R * 0.795, Math.cos(a) * R * 0.795, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -a), new Vector3(i % 6 ? 1 : 1.7, long, 1)));
  }
  scale.add(lines);
  for (const [r, thick] of [[R * 0.755, 0.014], [R * 0.5, 0.012]] as const) scale.add(new Mesh(new TorusGeometry(r, thick, 6, 120), METAL.gold));
  const maker = put(all, new Group(), [0, 0, 0.14]);
  words(maker, 'foottrace', 0.46, [0, -1.18, 0], { color: '#ffe3ab', engraved: true }); // below the middle, where the hands at rest do not cover it
  words(maker, 'steps, not hours', 0.25, [0, -1.72, 0], { color: '#d9c89d', weight: 500 });
  const ink = maker.children as (Mesh & { material: MeshBasicMaterial })[];

  const set = marks(all, [{ at: new Vector3(0, 0, 0.13), r: R * 0.627, size: 0.6 }], { metal: METAL.old });

  // the hands. The large one points at the step, and the thin one only goes round
  const hands = put(all, new Group(), [0, 0, 0.3]);
  const small = put(hands, new Group());
  meshOf(small, handShape(R * 0.385, 0.27), METAL.gold);
  const large = put(hands, new Group(), [0, 0, 0.12]);
  meshOf(large, handShape(R * 0.6, 0.24), METAL.gold);
  const thin = put(hands, new Group(), [0, 0, 0.26]);
  const ember = new MeshLambertMaterial({ color: '#ff7a3c', emissive: '#ff5a1c', emissiveIntensity: 0.75 });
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
  const wheels = WHEELS.map(({ x, y, z, r, arms: many, goes, of }) => {
    const one = put(inside, new Group(), [x, y, z]);
    meshOf(one, wheel(r, many), polished_.get(of)!);
    return { one, goes };
  });
  const lamp = new PointLight('#ffb35a', 0, 9, 1.4);
  lamp.position.set(0, -0.4, -0.1);
  all.add(lamp); // it is always there, only without light: a new lamp would mean that every material has to be prepared again
  const beam = halo(all, '#ffb45c', 13, 0, [0, AXIS - Y + 0.9, 0.2]);
  beam.renderOrder = 3;

  const gate = new Mesh(new CircleGeometry(DIAL + 0.1, 96), new MeshBasicMaterial({ colorWrite: false }));
  gate.position.set(0, Y, GATE);
  gate.renderOrder = -100;
  to.add(gate);

  // a curved glass over all of it
  const glass = new Mesh(new SphereGeometry(R * 2.4, 48, 12, 0, Math.PI * 2, 0, Math.asin(DIAL / (R * 2.4))).rotateX(Math.PI / 2).translate(0, 0, -Math.sqrt((R * 2.4) ** 2 - DIAL ** 2) + 0.42), new MeshStandardMaterial({ color: '#bcd0ff', metalness: 0, roughness: 0.04, transparent: true, opacity: 0.1, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, envMapIntensity: 1.5 }));
  glass.renderOrder = 5;
  all.add(glass);

  // snow lies on it, and at its foot
  const cap: readonly (readonly [V, V])[] = [
    [[0, R * 1.012, -0.05], [0.62, 0.16, 0.5]], [[-1.35, R * 0.985, 0], [1.15, 0.24, 0.62]], [[1.5, R * 0.968, 0], [1.05, 0.22, 0.6]], [[-2.55, R * 0.895, 0], [0.7, 0.17, 0.52]], [[2.65, R * 0.88, 0], [0.62, 0.15, 0.5]], [[0, R * 1.236, 0], [0.4, 0.1, 0.36]], [[0, R * 1.52, 0], [0.34, 0.09, 0.16]],
  ];
  const white = put(all, new Group());
  for (const [at, [w, h, d]] of cap) {
    const lump = solid(white, new SphereGeometry(1, 22, 14), paint('#eef3ff'), at);
    lump.scale.set(w, h, d);
    lump.rotation.z = -at[0] / R;
  }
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
    dial.visible = open < 0.9995;
    maker.visible = scale.visible = true;
    for (const one of ink) { one.material.opacity = (1 - win(0, 0.35, open)) * (1 - win(0.2, 0.7, cold)); one.visible = one.material.opacity > 0.01; }
    steps.forEach(({ behind }, i) => { const much = 1 - ease.inOut(win(0.35, 0.8, cold)); set(0, i + 1, much, much * light(i + 1, t, behind)); });
    lines.visible = cold < 0.6;
    // back is against the way of a clock
    const back = open * Math.PI * 2;
    large.rotation.z = back;
    small.rotation.z = Math.PI * 0.32 + back / NOW;
    const second = Math.floor(clock);
    const ticks = (((second + ease.back(win(0, 0.22, clock - second))) / 60 + 0.35) % 1) * Math.PI * 2;
    thin.rotation.z = -ticks * (1 - ease.inOut(win(0.3, 0.95, open))); // it stands up with the others, so that the way in is free
    thin.visible = cold < 0.5;
    inside.visible = gate.visible = open > 0.0005;
    wheels.forEach(({ one, goes }) => { one.rotation.z = goes * (back * 0.9 + t * 0.35 + clock * 0.06); });
    lamp.intensity = 46 * ease.out(win(0, 0.4, open));
    beam.material.opacity = 0.34 * ease.inOut(win(0.1, 0.9, open)) * near;
    beam.visible = beam.material.opacity > 0.01;
    glass.visible = open < 0.6;
    glass.material.opacity = 0.1 * (1 - win(0, 0.5, open)) * (1 - cold * 0.7);
  };
  return { act, parts: { hands, small, thin, snow: white, glass, mark: (step, light) => set(0, step, 1, light) } };
}
