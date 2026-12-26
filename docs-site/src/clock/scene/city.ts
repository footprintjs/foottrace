/** The old city around the tower: high narrow houses with steep roofs of slate, snow on them, chimneys, and light in some of the windows. All houses are drawn at once, and their windows are painted by the graphics card, so there can be hundreds of them. */
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, ExtrudeGeometry, Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, MeshLambertMaterial, Quaternion, Shape, Vector2, Vector3, type Object3D } from 'three';
import { halo, paint, put, solid, weld } from '../../film/look.ts';
import { rng } from '../../film/math.ts';
import { rising } from './tower.ts';

export interface House { readonly x: number; readonly z: number; readonly wide: number; readonly high: number; readonly roof: number; readonly deep: number; readonly look: number }
/** A row of houses from `from` to `until`, one beside the other. */
export function row(seed: number, from: number, until: number, z: number, [low, tall]: readonly [number, number], [narrow, broad]: readonly [number, number]): House[] {
  const random = rng(seed);
  const all: House[] = [];
  for (let x = from; x < until;) {
    const wide = narrow + random() * (broad - narrow);
    all.push({ x: x + wide / 2, z: z - random() * 1.2, wide, high: low + random() * (tall - low), roof: 2.1 + random() * 1.5, deep: 5.4 + random() * 1.6, look: random() });
    x += wide + 0.02;
  }
  return all;
}
/** Plaster and stone, as grey and as cold as the night makes them. */
const WALLS = ['#6a7180', '#77756f', '#5d6675', '#70696a', '#646c74', '#7d7a78'].map((one) => new Color(one));

const NOISE = `
float ch(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(ch(i), ch(i + vec2(1, 0)), f.x), mix(ch(i + vec2(0, 1)), ch(i + vec2(1, 1)), f.x), f.y); }`;
/** Something of which there are many. `own` is a number of each one: how it looks, and how much light is in its windows. */
function many(shape: BufferGeometry, paints: string, gives: string): { readonly shape: BufferGeometry; readonly material: MeshLambertMaterial } {
  const material = new MeshLambertMaterial({ color: '#ffffff' });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 own; varying vec2 vOwn; varying vec3 vIn, vSize, vWay;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOwn = own; vIn = position; vWay = normal; vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vOwn; varying vec3 vIn, vSize, vWay;${NOISE}`)
      .replace('#include <map_fragment>', paints).replace('#include <emissivemap_fragment>', gives);
  };
  material.customProgramCacheKey = () => paints;
  return { shape, material };
}
/** A house: 1 wide, 1 high and 1 deep. Its floors and its windows come from how large it is made. */
const HOUSE = many(new BoxGeometry(1, 1, 1).translate(0, 0.5, -0.5), `
bool long_ = abs(vWay.x) > .5;
vec2 all = long_ ? vSize.zy : vSize.xy, at = vec2(long_ ? -vIn.z : vIn.x + .5, vIn.y) * all;
float seed = vOwn.x * 91.7 + (long_ ? 5. + sign(vWay.x) : 0.);
float px = max(fwidth(at.x), fwidth(at.y));
vec2 cells = max(vec2(1.), floor(all / vec2(1.02, 1.42))), size = all / cells, b = at / size, which = floor(b), p = (fract(b) - .5) * size;
bool shop = which.y < 1. && all.y > 4.;
vec2 half_ = shop ? vec2(.38, .46) : vec2(.2, .37 - .02 * which.y);
vec2 q = abs(p - vec2(0., shop ? -.12 : .02)) - half_;
float edge = max(q.x, q.y), hole = 1. - smoothstep(-px, px, edge);
float frame = smoothstep(-px, px, edge) * (1. - smoothstep(.055, .055 + px * 1.5, edge));
float cross_ = max(1. - smoothstep(.016, .016 + px, abs(p.x)), 1. - smoothstep(.016, .016 + px, abs(p.y - .12))) * hole * (1. - smoothstep(.04, .12, px));
float sill = (1. - smoothstep(.27, .27 + px, abs(p.x))) * smoothstep(-.5 - px, -.5, p.y) * (1. - smoothstep(-.43, -.43 + px, p.y)) * (shop ? 0. : 1.);
float r = ch(which + seed), lit = step(1. - vOwn.y * (shop ? 1.7 : 1.), r);
float side_ = abs(vWay.y) > .5 || all.y < .8 ? 0. : 1.; // no windows on the top, and none in an edge
float dirt = .74 + .34 * cn(at * vec2(.9, .35) + seed) + .1 * cn(at * 5.);
diffuseColor.rgb *= dirt;
diffuseColor.rgb *= 1. - .55 * exp(-(all.y - at.y) * 1.5); // it is dark under the roof
diffuseColor.rgb *= 1. - .25 * (1. - smoothstep(.0, .07 + px, abs(fract(b.y) - .0) * size.y)) * side_; // a course of stone at each floor
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.35, frame * side_);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .67, .76), sill * side_);
float glass = hole * side_ * (1. - cross_);
vec3 inside_ = mix(vec3(1., .55, .17), vec3(1., .80, .47), ch(which + seed + 3.)) * (.5 + .5 * smoothstep(-.4, .3, p.y)) * (.7 + .5 * ch(which + seed + 9.)) * (1. - .45 * smoothstep(.06, .2, abs(p.x)) * step(.5, ch(which + seed + 5.)));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.028, .04, .07), glass);`, `
totalEmissiveRadiance += diffuseColor.rgb * .1;
totalEmissiveRadiance += inside_ * glass * lit * 1.05 + vec3(.05, .07, .11) * glass * (1. - lit) * smoothstep(-.2, .5, p.y + p.x);
totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .56, .24) * exp(-at.y * .55) * 1.1 * side_ * (1. - glass); // the lamps of the street`);
/** A steep roof: 1 wide, 1 high and 1 deep, with its ridge from the front to the back. */
const ROOF = many(new ExtrudeGeometry(new Shape([[-0.5, 0], [0.5, 0], [0, 1]].map(([x, y]) => new Vector2(x, y))), { depth: 1, bevelEnabled: false }).translate(0, 0, -1), `
float slope = step(abs(vWay.z), .5), up = vIn.y * length(vec2(vSize.x * .5, vSize.y)), far_ = max(fwidth(up), fwidth(vIn.z * vSize.z));
vec2 at = vec2(vIn.z * vSize.z, up), b = at / vec2(.34, .3);
float line = floor(b.y); b.x += .5 * mod(line, 2.);
float slate = .8 + .4 * ch(vec2(floor(b.x), line) + vOwn.x) * (1. - smoothstep(.1, .35, far_));
slate *= 1. - .4 * (1. - smoothstep(.0, .16, fract(b.y))) * (1. - smoothstep(.06, .2, far_));
vec3 roof_ = vec3(.115, .14, .20) * slate;
float grain_ = cn(at * 4.);
float much = cn(at * vec2(.8, .55) + vOwn.x * 60.) * .7 + cn(at * 2.6 + vOwn.x * 9.) * .3;
float snow_ = smoothstep(.2, .5, much + .2 * (1. - vIn.y) - .02 + .2 * (vOwn.x - .5)) * (.86 + .14 * grain_);
// the front of a house goes on up to the ridge, and there is a window in it
vec2 g = abs(vec2(vIn.x * vSize.x, vIn.y * vSize.y - vSize.y * .34)) - vec2(.2, .34);
float hole = (1. - smoothstep(0., .02 + far_, max(g.x, g.y))) * (1. - slope) * step(2.4, vSize.x), lit = step(.45, ch(vOwn + 2.));
vec3 front = mix(diffuseColor.rgb * (.74 + .34 * cn(vIn.xy * vSize.xy * .8 + vOwn.x * 40.)), vec3(.028, .04, .07), hole);
diffuseColor.rgb = mix(front, mix(roof_, vec3(.70, .76, .87), snow_), slope);`, 'totalEmissiveRadiance += diffuseColor.rgb * .22 + vec3(1., .66, .28) * hole * lit * .9;');

interface Piece { readonly at: readonly [number, number, number]; readonly size: readonly [number, number, number]; readonly turn?: number; readonly own: number; readonly lit?: number }
function all(to: Object3D, { shape, material }: typeof HOUSE, pieces: readonly Piece[], shadow: boolean): InstancedMesh {
  const own = shape.clone();
  own.setAttribute('own', new InstancedBufferAttribute(new Float32Array(pieces.flatMap(({ own, lit = 0 }) => [own, lit])), 2));
  const mesh = put(to, new InstancedMesh(own, material, pieces.length));
  pieces.forEach(({ at, size, turn = 0, own }, i) => {
    mesh.setMatrixAt(i, new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(0, turn, 0)), new Vector3(...size)));
    mesh.setColorAt(i, WALLS[Math.floor(own * WALLS.length) % WALLS.length]!);
  });
  mesh.castShadow = mesh.receiveShadow = shadow;
  mesh.frustumCulled = false;
  return mesh;
}
/** How the ground goes up and down. */
type Ground = (x: number, z: number) => number;
/** Rows of houses that look at us. `lit` is how many of their windows have light, and with `fine` they have small windows in their roofs, and chimneys. */
export function houses(to: Object3D, list: readonly House[], ground: Ground, { lit = 0.3, fine = true, shadow = false } = {}): Group {
  const group = put(to, new Group());
  const [walls, roofs]: [Piece[], Piece[]] = [[], []];
  for (const { x, z, wide, high: tall, roof, deep, look } of list) {
    const random = rng(Math.floor(look * 9973) + 1);
    const low = Math.min(ground(x, z), ground(x, z - deep)) - 0.4;
    const top = low + tall;
    walls.push({ at: [x, low, z], size: [wide, tall, deep], own: look, lit });
    walls.push({ at: [x, top - 0.16, z + 0.12], size: [wide + 0.1, 0.2, deep + 0.24], own: 0.99 }); // the edge below the roof
    const across = look > 0.42; // most of them show us the long side of their roof
    roofs.push(across ? { at: [x - wide / 2 - 0.06, top, z - deep / 2], size: [deep + 0.5, roof, wide + 0.12], turn: Math.PI / 2 * -1, own: look } : { at: [x, top, z + 0.2], size: [wide + 0.3, roof * 1.25, deep + 0.4], own: look });
    if (!fine) continue;
    if (across) for (let i = 0, two = wide > 4 ? 2 : 1; i < two; i++) { // a small house in the roof, with a window
      const [at, h] = [x + (i - (two - 1) / 2) * 1.7, 1.05];
      walls.push({ at: [at, top + 0.18, z - 0.42], size: [0.86, h, 1.7], own: look, lit: lit * 1.9 });
      roofs.push({ at: [at, top + 0.18 + h, z - 0.34], size: [1.12, 0.55, 1.9], own: random() });
    }
    const [chimney, ridge] = [x + (random() > 0.5 ? 1 : -1) * wide * 0.4, top + roof * (across ? 1 : 0.8)];
    for (const [w, h, y] of [[0.62, 1.5, -0.8], [0.74, 0.14, 0.7]] as const) walls.push({ at: [chimney, ridge + y, z - deep * 0.5 + w / 2], size: [w, h, w], own: 0.3 });
    for (const side of [-0.16, 0.16]) walls.push({ at: [chimney + side, ridge + 0.82, z - deep * 0.5 + 0.09], size: [0.16, 0.36, 0.16], own: 0.55 });
  }
  all(group, HOUSE, walls, shadow);
  all(group, ROOF, roofs, shadow);
  return group;
}

/** The city behind the tower. It goes on until the mist takes it. */
export function city(to: Object3D, ground: Ground): void {
  const flat = () => -0.6;
  houses(to, [...row(5, -86, -7.8, -3.6, [4.6, 6.6], [2.8, 4.4]), ...row(12, 7.8, 60, -3.6, [4.6, 6.6], [2.8, 4.4])], ground, { lit: 0.34 });
  houses(to, [-15, -26, -38, -51].flatMap((z, i) => row(23 + i, -56 - i * 14, 56 + i * 14, z, [4.8, 7.6 + i * 0.4], [3, 5])), flat, { lit: 0.3 });
  houses(to, [-66, -82, -100, -122, -148].flatMap((z, i) => row(41 + i, -120 - i * 16, 120 + i * 16, z, [6, 10 + i], [4, 8])), flat, { lit: 0.34, fine: false });
  // two churches and a dome, far away
  const far = put(to, new Group());
  const [wall, roof] = [paint('#4a5570'), paint('#38445f')];
  const towers: Piece[] = [];
  for (const [x, z, tall] of [[-37, -78, 24], [58, -92, 27], [33, -64, 17]] as const) {
    towers.push({ at: [x, 0, z], size: [3.6, tall * 0.62, 3.6], own: 0.02, lit: 0.12 }, { at: [x, 0, z - 3.6], size: [5, 9, 15], own: 0.35, lit: 0.4 });
    solid(far, rising([[2.1, tall * 0.62], [1.7, tall * 0.68], [1.25, tall * 0.7], [0, tall * 1.18]], 8), roof, [x, 0, z - 1.8], false);
    solid(far, rising([[3, 9], [0.3, 13]]).scale(1, 1, 2.6), roof, [x, 0, z - 11], false);
  }
  const DOME = [-74, -116] as const;
  towers.push({ at: [DOME[0], 0, DOME[1] + 9], size: [22, 11, 18], own: 0.35, lit: 0.35 });
  solid(far, new CylinderGeometry(5.2, 5.4, 6, 24), wall, [DOME[0], 14, DOME[1]], false);
  solid(far, new LatheGeometry([[5.5, 0], [5.2, 0.5], [4.9, 2.2], [3.9, 4.2], [2.3, 5.8], [1, 6.5], [0.9, 8.4], [1.2, 8.6], [0.5, 9.8], [0.12, 10.4], [0, 13]].map(([r, y]) => new Vector2(r, y)), 28), roof, [DOME[0], 17, DOME[1]], false);
  weld(far);
  all(to, HOUSE, towers, false);
  // light in the streets between the rows, and mist over them
  const random = rng(8);
  for (const [z, wide] of [[-10, 26], [-21, 34], [-33, 44], [-46, 58], [-60, 74], [-90, 110]] as const) for (let i = 0; i < 5; i++) {
    const one = halo(to, '#ff9a48', 12 + random() * 9 + wide * 0.1, 0.5, [(i - 2 + (random() - 0.5) * 0.7) * wide * 0.42 + (z === -10 ? Math.sign(i - 1.9) * 7 : 0), 6.2, z]);
    one.scale.y *= 0.55;
  }
  for (const [y, z, size, much] of [[5, -57, 190, 0.12], [9, -115, 330, 0.17]] as const) halo(to, '#7f95c6', size, much, [0, y, z]).scale.y = size * 0.17;
}
