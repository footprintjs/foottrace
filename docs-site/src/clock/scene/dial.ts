/** The dial of a large old clock tower, in black and white: ten panes of milky glass between ribs of black iron, with lamps behind them. Its middle is open, so that the wheels can always be seen. */
import { CircleGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry, type Object3D } from 'three';
import { box, put, rod, solid, tube, weld, type V } from '../../film/look.ts';
import { PICTURE } from '../plan.ts';
import { NOW } from '../script.ts';
import { METAL } from './metal.ts';
import { STONE } from './stone.ts';
import { joined } from './works.ts';

/** From where to where the glass goes, and where the iron ring in it is. Each is a part of the frame's radius. */
export const GLASS = { from: 0.47, ring: 0.785, to: 0.86, marks: PICTURE.marks } as const;

/** Milky glass with a lamp behind it: bright in the middle of each pane, and darker towards the iron. Behind the hand that goes back, there is none. */
function glass(r: number) {
  const uniforms = { open: { value: 0 }, ice: { value: 0 }, sheen: { value: 0 }, glow: { value: 0 } };
  const material = new MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 0.3, envMapIntensity: 0.3 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vD;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvD = position.xy / ${r.toFixed(3)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vD; uniform float open, ice, sheen, glow;
float dh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float dn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(dh(i), dh(i + vec2(1, 0)), f.x), mix(dh(i + vec2(0, 1)), dh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float rr = length(vD), aa = atan(vD.x, vD.y), turn = fract(aa / 6.2831853 + 1.);
if (open > 0. && turn > 1. - open) discard;
// ice grows from the edge to the middle, in long thin needles, and at the end over the open middle too
float grow = ice * 1.7 - (1. - rr) * .85;
float bend = dn(vD * 4.5) * 1.7 + dn(vD * 11.) * .5;
float long_ = 1. - abs(2. * dn(vec2(aa * 7. + bend, rr * 2.1 + 3.)) - 1.), fern = 1. - abs(2. * dn(vec2(aa * 23. + bend * 3.4, rr * 7. - abs(fract(aa * 7. + bend) - .5) * 5.)) - 1.), dust = dn(vD * 60.);
float ferns = long_ * long_ * long_ * .3 + fern * fern * fern * .34 + dn(vD * 3.4 + 5.) * .3 + dust * .12;
float frosty = smoothstep(-.05, .62, grow - .42 + ferns * .6) * step(.001, ice);
if (rr < ${(GLASS.from / GLASS.to).toFixed(4)} && frosty < .55) discard;
vec3 snowy = mix(vec3(.42, .43, .47), vec3(.93, .93, .92), smoothstep(.1, .66, ferns));
float side = (.5 - abs(fract(turn * ${NOW}. + .5) - .5)) * rr * ${((2 * Math.PI) / NOW).toFixed(4)};
float near = min(side, min(rr - ${(GLASS.from / GLASS.to).toFixed(4)}, max(0., 1. - rr)));
float lamp = smoothstep(-.02, .2, near);
vec3 pale = mix(vec3(.62, .57, .50), vec3(1., .97, .90), lamp) * (.93 + .1 * dn(vD * 7.));
// a black line for each half step, near the edge
float ticks = abs(fract(turn * 50. + .5) - .5) / 50. * 6.2831853 * rr, thin = fwidth(rr);
pale *= 1. - .93 * (1. - smoothstep(.006, .006 + thin, ticks)) * smoothstep(.935, .935 + thin, rr) * (1. - smoothstep(.975, .975 + thin, rr));
diffuseColor.rgb = mix(pale, snowy, frosty * .96);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .95, frosty);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += pale * mix(.34, .72, lamp) * vec3(1., .95, .86) * (1. - frosty) * glow;
totalEmissiveRadiance += snowy * frosty * .07;
totalEmissiveRadiance += vec3(1., .62, .18) * exp(-(1. - open - turn) * 6.2831853 * rr * 16.) * step(.001, open) * 1.6;`);
  };
  return { material, uniforms };
}

let still: MeshBasicMaterial | undefined;
/** The same glass, for a dial that nobody turns. */
export const milky = () => (still ??= new MeshBasicMaterial({ color: '#f3ebdb' }));

/** The same thing at each rib, half way between two marks. */
function around(to: Object3D, shape: BufferGeometry, r: number) {
  const all = new InstancedMesh(shape, METAL.black, NOW);
  for (let i = 0; i < NOW; i++) {
    const a = ((i + 0.5) / NOW) * Math.PI * 2;
    all.setMatrixAt(i, new Matrix4().compose(new Vector3(Math.sin(a) * r, Math.cos(a) * r, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -a), new Vector3(1, 1, 1)));
  }
  all.castShadow = all.receiveShadow = true;
  all.frustumCulled = false;
  return put(to, all);
}
/** A small curl of iron beside a rib. It begins at the rib and rolls up away from it. */
function curl(side: 1 | -1, up: 1 | -1, large: number): BufferGeometry {
  const points: V[] = Array.from({ length: 15 }, (_, i) => { const [a, r] = [(i / 14) * Math.PI * 2.5, large * (1 - (i / 14) * 0.72)]; return [side * (0.1 + large * 1.05 - Math.cos(a) * r), up * (large * 0.9 + Math.sin(a) * r), 0]; });
  return tube(points, 0.036, 40, 7);
}

/** `r` is the radius of the frame around it. */
export function dialOf(to: Object3D, r: number) {
  const { material, uniforms } = glass(r * GLASS.to);
  const panes = put(to, new Mesh(new CircleGeometry(r * GLASS.to, 160), material), [0, 0, 0.12]);
  panes.receiveShadow = true;

  // the iron: three rings, a rib between each two panes, and curls where they meet
  const iron = put(to, new Group(), [0, 0, 0.17]);
  const rings = put(iron, new Group());
  const flat = (at: number, thick: number, deep: number) => solid(rings, new TorusGeometry(r * at, thick, 10, 160).scale(1, 1, deep), METAL.black);
  flat(GLASS.from, 0.13, 1.3);
  flat(GLASS.from + 0.035, 0.035, 1);
  flat(GLASS.ring, 0.05, 1.2);
  flat(GLASS.to - 0.004, 0.09, 1.4);
  weld(rings);
  const long = r * (GLASS.to - GLASS.from);
  const [knob, stud] = [new SphereGeometry(0.15, 16, 10).scale(1, 1, 0.7), new SphereGeometry(0.045, 8, 6)];
  around(iron, joined(
    box(0.15, long, 0.12, 0.04, 2), knob.clone().translate(0, long / 2 - r * (GLASS.to - GLASS.ring), 0.04), knob.translate(0, -long / 2, 0.06),
    ...[-0.24, -0.08, 0.08, 0.22].map((at) => stud.clone().translate(0, long * at, 0.08)),
    ...([1, -1] as const).flatMap((side) => [curl(side, 1, 0.2).translate(0, -long / 2 + 0.16, 0), curl(side, -1, 0.15).translate(0, long / 2 - r * (GLASS.to - GLASS.ring) - 0.06, 0)]),
  ), r * ((GLASS.from + GLASS.to) / 2));
  // rods that hold the hands. The three below are left out, because there the way goes in
  const rods = put(to, new Group(), [0, 0, 0.02]);
  for (let i = 0; i < NOW; i++) {
    const a = ((i + 0.5) / NOW) * Math.PI * 2;
    if (Math.cos(a) < -0.9) continue;
    solid(rods, rod(0.045, r * GLASS.from, { fine: 8 }).translate(0, (r * GLASS.from) / 2, 0).rotateZ(-a), METAL.black);
  }
  solid(rods, new CylinderGeometry(0.5, 0.5, 0.2, 40).rotateX(Math.PI / 2), METAL.black);
  weld(rods);

  // the wall between the dial and the way in, so that nobody looks out beside them
  const wall = new CylinderGeometry(r * GLASS.to + 0.1, r * GLASS.to + 0.1, 2, 96, 1, true).rotateX(Math.PI / 2).scale(-1, 1, 1);
  for (let i = 0, normal = wall.attributes.normal!; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), 0);
  solid(to, wall, STONE.iron, [0, 0, -0.98], false);

  // the lamp room behind the wheels, as long as the way in is not open
  const room = put(to, new Mesh(new CircleGeometry(r * GLASS.to, 64), new MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false })), [0, 0, -1.25]);
  room.material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vR;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvR = position.xy / ${(r * GLASS.to).toFixed(3)};`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vR;').replace('#include <color_fragment>', 'float far = length(vR - vec2(0., -.12)); diffuseColor.rgb = mix(vec3(1., .56, .17), vec3(.17, .055, .012), smoothstep(.0, .6, far));');
  };
  room.material.customProgramCacheKey = () => 'lamp room';
  return { panes, uniforms, iron, rods, room };
}
