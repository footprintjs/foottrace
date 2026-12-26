/** What a clock is made of: the wooden frame around its dial, its wheels, its hands, and the ten marks. Each mark is a boot print, because each step leaves one. */
import {
  BufferGeometry, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, Path, PlaneGeometry, Quaternion, Shape, SplineCurve, TorusGeometry, Vector2, Vector3, Color, SphereGeometry,
  type Material, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SOLE } from '../../film/boot.ts';
import { softly } from '../../film/look.ts';
import { NOW } from '../script.ts';
import { METAL } from './metal.ts';

const bare = (shape: BufferGeometry) => { const one = shape.index ? shape.toNonIndexed() : shape; for (const name of Object.keys(one.attributes)) if (name !== 'position' && name !== 'normal') one.deleteAttribute(name); return one; };
export const joined = (...shapes: BufferGeometry[]) => mergeGeometries(shapes.map(bare));

/** The outline of a wheel with teeth. */
function teeth(r: number, many: number, deep: number, wide = 0.5) {
  const shape = new Shape();
  for (let i = 0; i < many; i++) {
    const at = (part: number, far: number) => { const a = ((i + part) / many) * Math.PI * 2; return [Math.cos(a) * far, Math.sin(a) * far] as const; };
    const [low, high] = [r - deep, r];
    if (i === 0) shape.moveTo(...at(0, low));
    for (const [part, far] of [[0.5 - wide / 2, low], [0.5 - wide / 3.6, high], [0.5 + wide / 3.6, high], [0.5 + wide / 2, low], [1, low]] as const) shape.lineTo(...at(part, far));
  }
  return shape;
}

/** A frame of turned wood with the radius 1 and an edge of brass inside of it, seen from the front. With a `ring` it can hang on a chain. */
export function frameShapes(fine = 128, ring = false) {
  // both go from the back, around the outside, to the front, and back through the opening
  const turned = (points: readonly (readonly [number, number])[], many: number) => new LatheGeometry(new SplineCurve(points.map(([x, y]) => new Vector2(x, y))).getPoints(many), fine).rotateX(Math.PI / 2);
  const wood = turned([[OPEN + 0.02, -0.15], [0.93, -0.155], [0.985, -0.12], [0.997, -0.04], [0.992, 0.035], [0.965, 0.07], [0.945, 0.078], [0.94, 0.1], [0.925, 0.132], [0.9, 0.138], [0.878, 0.12], [0.872, 0.09], [OPEN + 0.02, 0.07], [OPEN + 0.02, -0.15]], 64);
  const brass = turned([[OPEN, -0.15], [OPEN + 0.028, -0.15], [OPEN + 0.03, 0.05], [OPEN + 0.024, 0.088], [OPEN + 0.01, 0.092], [OPEN, 0.06], [OPEN, -0.15]], 36);
  if (!ring) return { wood, brass };
  return { wood, brass: joined(brass, new CylinderGeometry(0.05, 0.075, 0.12, 24).translate(0, 1.04, 0), new SphereGeometry(0.062, 24, 14).translate(0, 1.115, 0), new TorusGeometry(0.19, 0.03, 16, 48).scale(1, 0.94, 1).translate(0, 1.32, 0)) };
}
const OPEN = 0.845;
/** A large wheel without a middle, so that one can go through it. */
export function rim(open: number, r: number, deep: number) {
  const shape = teeth(r, Math.round((2 * r) / 0.2), 0.2);
  shape.holes.push(new Path().absarc(0, 0, open, 0, Math.PI * 2, true));
  return new ExtrudeGeometry(shape, { depth: deep, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 1, curveSegments: 72 });
}

/** A wheel of the clock, with windows between its arms. */
export function wheel(r: number, arms = 5, deep = 0.18) {
  const shape = teeth(r, Math.max(12, Math.round((2 * r) / 0.115)), 0.115);
  const [inner, outer] = [Math.max(0.16, r * 0.24), r * 0.76];
  const gap = 0.16;
  for (let i = 0; i < arms; i++) {
    const [a, b] = [(i / arms) * Math.PI * 2, ((i + 1) / arms) * Math.PI * 2];
    const [near, far] = [gap / inner / 2, gap / outer / 2];
    const hole = new Path();
    hole.absarc(0, 0, outer, a + far, b - far, false);
    hole.absarc(0, 0, inner, b - Math.min(near, (b - a) / 2.2), a + Math.min(near, (b - a) / 2.2), true);
    shape.holes.push(hole);
  }
  const axle = new CylinderGeometry(inner * 0.42, inner * 0.42, deep * 2.4, 20).rotateX(Math.PI / 2).translate(0, 0, deep / 2);
  return joined(new ExtrudeGeometry(shape, { depth: deep, bevelSize: 0.012, bevelThickness: 0.014, bevelSegments: 1, curveSegments: 24 }), axle);
}

/** A part of an outline between two lines that go across it. */
function between(points: readonly (readonly [number, number])[], from: number, to: number) {
  const cut = (all: readonly (readonly [number, number])[], keep: (u: number) => boolean, at: number) => all.flatMap((a, i) => {
    const b = all[(i + 1) % all.length]!;
    const goes = keep(a[0]) !== keep(b[0]) ? [[at, a[1] + ((b[1] - a[1]) * (at - a[0])) / (b[0] - a[0])] as const] : [];
    return keep(a[0]) ? [a, ...goes] : goes;
  });
  return cut(cut(points, (u) => u > from, from), (u) => u < to, to);
}
/** A boot print of metal bars, 2 long. It looks along +x. */
export function bootShape(left: boolean, deep = 0.09, bevel = true) {
  const bars = [[-1, -0.76], [-0.69, -0.42], [-0.13, 0.14], [0.21, 0.46], [0.53, 0.75], [0.82, 1]] as const;
  return joined(...bars.map(([from, to]) => new ExtrudeGeometry(new Shape(between(SOLE, from, to).map(([u, v]) => new Vector2(u, left ? -v : v))), { depth: deep, bevelEnabled: bevel, bevelSize: 0.022, bevelThickness: 0.03, bevelSegments: 2 })));
}

/** Where the mark of a step is on a dial: 10 is at the top, and the time goes clockwise. */
export const markAt = (step: number) => { const a = (step / NOW) * Math.PI * 2; return { x: Math.sin(a), y: Math.cos(a), turn: -a }; };
/** Ten prints that walk around a dial. Returns what sets how much of a print is there, and how much light is in it. */
export function marks(to: Object3D, dials: readonly { readonly at: Vector3; readonly r: number; readonly size: number }[], { metal = METAL.print as Material, fine = true } = {}) {
  const many = dials.length * NOW;
  const glows = new MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, toneMapped: false, fog: false });
  // the colour of each print says how much light is in it. It has to be seen on pale enamel, so it is an ember and not gold
  glows.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', 'float lit = vColor.r; diffuseColor = vec4(mix(vec3(.34, .05, .005), vec3(.86, .095, .008), smoothstep(.1, .9, lit)), smoothstep(0., .75, lit));'); };
  // left and right are two shapes, and each of them is drawn at once for all dials
  const feet = [false, true].map((left) => {
    const shape = bootShape(left, 0.1, fine);
    return { prints: new InstancedMesh(shape, metal, many / 2), lights: new InstancedMesh(shape, glows, many / 2) };
  });
  const halos = new InstancedMesh(new PlaneGeometry(5.4, 4.4), new MeshBasicMaterial({ map: softly(), color: '#ffffff', transparent: true, depthWrite: false, toneMapped: false, fog: false }), many);
  halos.material.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', 'diffuseColor = vec4(1., .30, .02, diffuseColor.a * vColor.r);'); };
  for (const one of [...feet.flatMap(({ prints, lights }) => [prints, lights]), halos]) { one.frustumCulled = false; to.add(one); }
  // first the light around a print, and then the print, so that it keeps its own colour
  halos.renderOrder = 1;
  for (const { lights } of feet) lights.renderOrder = 2;
  const [turn, z, none] = [new Quaternion(), new Vector3(0, 0, 1), new Matrix4().makeScale(0, 0, 0)];
  const colour = new Color();
  return (dial: number, step: number, there: number, light: number) => {
    const { at, r, size } = dials[dial]!;
    const { x, y, turn: a } = markAt(step);
    const left = step % 2;
    const far = r + (left ? 1 : -1) * size * 0.28;
    const place = (much: number, before: number) => new Matrix4().compose(new Vector3(at.x + x * far, at.y + y * far, at.z + before), turn.setFromAxisAngle(z, a), new Vector3(size * much, size * much, size));
    const { prints, lights } = feet[left]!;
    const [i, all] = [dial * (NOW / 2) + Math.floor((step - 1) / 2), dial * NOW + step - 1];
    prints.setMatrixAt(i, there > 0.01 ? place(there, 0) : none);
    lights.setMatrixAt(i, there > 0.01 && light > 0.01 ? place(there * 1.01, size * 0.012) : none);
    halos.setMatrixAt(all, there > 0.01 && light > 0.05 ? place(there * (0.7 + light * 0.3), size * 0.3) : none);
    lights.setColorAt(i, colour.setScalar(light));
    halos.setColorAt(all, colour.setScalar(light * light * 0.5));
    for (const one of [prints, lights, halos]) { one.instanceMatrix.needsUpdate = true; if (one.instanceColor) one.instanceColor.needsUpdate = true; }
  };
}

/** One of the hands: it points up, and has a ring near its end. `long` is from the middle to its tip. */
export function handShape(long: number, wide: number) {
  const [moon, r, hole] = [long * 0.765, wide * 1.35, wide * 0.86];
  const shape = new Shape();
  shape.moveTo(-wide * 0.52, -long * 0.16);
  shape.lineTo(wide * 0.52, -long * 0.16);
  shape.lineTo(wide * 0.24, moon - r * 0.96);
  shape.absarc(0, moon, r, -Math.PI / 2 + 0.24, Math.PI / 2 - 0.3, false);
  shape.lineTo(wide * 0.3, moon + r * 1.25);
  shape.lineTo(0, long);
  shape.lineTo(-wide * 0.3, moon + r * 1.25);
  shape.absarc(0, moon, r, Math.PI / 2 + 0.3, Math.PI * 1.5 - 0.24, false);
  shape.closePath();
  shape.holes.push(new Path().absarc(0, moon, hole, 0, Math.PI * 2, true));
  return new ExtrudeGeometry(shape, { depth: wide * 0.34, bevelSize: wide * 0.09, bevelThickness: wide * 0.1, bevelSegments: 2, curveSegments: 24 });
}
export const meshOf = (to: Object3D, shape: BufferGeometry, material: Material, shadow = true) => {
  const one = new Mesh(shape, material);
  one.castShadow = one.receiveShadow = shadow;
  to.add(one);
  return one;
};

/** Links of a chain along a line. */
export function chainOf(to: Object3D, points: readonly Vector3[], link: number, thick: number, every: number, fine = 10): InstancedMesh {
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
