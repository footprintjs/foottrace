/** What the night is made of: matte colours, things that give light, soft shapes, and printed words. */
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial,
  PlaneGeometry, Shape, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3, AdditiveBlending, type Material, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from './math.ts';

export type V = readonly [x: number, y: number, z: number];

const paints = new Map<string, MeshLambertMaterial>();
/** A matte colour. It gives a little light of its own, so that nothing is black by night. The same colour is the same material, so that what stands still can be welded into one piece. */
export function paint(color: string): MeshLambertMaterial {
  if (!paints.has(color)) paints.set(color, new MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.3 }));
  return paints.get(color)!;
}
/** A colour that gives its own light. Each one is a material of its own, so that it can be turned up and down. */
export const lamp = (color: string, much = 1) => new MeshLambertMaterial({ color, emissive: color, emissiveIntensity: much });
/** Smooth as glass, for eyes and visors. */
export const gloss = (color: string) => new MeshStandardMaterial({ color, roughness: 0.32, metalness: 0 });

export const put = <T extends Object3D>(to: Object3D, what: T, [x, y, z]: V = [0, 0, 0]): T => {
  what.position.set(x, y, z);
  to.add(what);
  return what;
};
export const solid = (to: Object3D, shape: BufferGeometry, material: Material, at: V = [0, 0, 0], shadow = true) => {
  const mesh = put(to, new Mesh(shape, material), at);
  mesh.castShadow = mesh.receiveShadow = shadow;
  return mesh;
};

export const ball = (r: number, fine = 24) => new SphereGeometry(r, fine, Math.ceil(fine * 0.7));
export const pill = (r: number, long: number, fine = 16) => new CapsuleGeometry(r, long, 8, fine);
export const rod = (r: number, long: number, { top = r, fine = 10 } = {}) => new CylinderGeometry(top, r, long, fine);
export const ring = (r: number, thick: number, fine = 28) => new TorusGeometry(r, thick, 10, fine);
export const brick = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
const rounded = (w: number, h: number, round: number) => {
  const r = Math.min(round, w / 2 - 0.001, h / 2 - 0.001);
  const [x, y] = [w / 2 - r, h / 2 - r];
  return new Shape().absarc(x, y, r, 0, Math.PI / 2, false).absarc(-x, y, r, Math.PI / 2, Math.PI, false).absarc(-x, -y, r, Math.PI, Math.PI * 1.5, false).absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2, false);
};
/** A box with soft edges, around its middle. */
export function box(w: number, h: number, d: number, round = 0.08, fine = 5) {
  const b = Math.min(round, w / 2 - 0.001, h / 2 - 0.001, d / 2) * 0.6;
  return new ExtrudeGeometry(rounded(w, h, round), { depth: d - b * 2, bevelSize: b * 0.6, bevelOffset: -b * 0.6, bevelThickness: b, bevelSegments: 2, curveSegments: fine }).translate(0, 0, b - d / 2);
}
const curve = (points: readonly V[]) => new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'catmullrom', 0.5);
export const tube = (points: readonly V[], r: number, bits = 32, fine = 9) => new TubeGeometry(curve(points), bits, r, fine);

/** Makes one piece of each colour out of all that stands still in a group. A phone draws a few large things faster than many small ones. */
export function weld(group: Group): Group {
  group.updateMatrixWorld(true);
  const home = group.matrixWorld.clone().invert();
  const parts = new Map<string, { material: Material; shadow: boolean; shapes: BufferGeometry[] }>();
  const meshes: Mesh[] = [];
  group.traverse((one) => { if (one instanceof Mesh && !(one.material as MeshBasicMaterial).map) meshes.push(one); });
  for (const { geometry, material, matrixWorld, castShadow } of meshes) {
    const shape: BufferGeometry = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(shape.attributes)) if (name !== 'position' && name !== 'normal') shape.deleteAttribute(name);
    shape.applyMatrix4(matrixWorld).applyMatrix4(home);
    const key = `${(material as Material).id} ${castShadow}`;
    if (!parts.has(key)) parts.set(key, { material: material as Material, shadow: castShadow, shapes: [] });
    parts.get(key)!.shapes.push(shape);
  }
  for (const one of meshes) one.removeFromParent();
  for (const { material, shadow, shapes } of parts.values()) solid(group, mergeGeometries(shapes), material, [0, 0, 0], shadow);
  return group;
}

const SANS = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
/** The letters of the titles: ../watch/parts.css has them too. */
const LETTERS = "'Abril Fatface', 'Bodoni 72', Didot, Georgia, serif";
/** What a pen writes on a canvas in one font. When the font comes late, it is all written once more. */
export function printed(canvas: HTMLCanvasElement, font: string, write: () => void): CanvasTexture {
  write();
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  if (!document.fonts.check(font)) document.fonts.load(font).then(() => { write(); map.needsUpdate = true; }, () => {}); // without it, the letters of the computer stay
  return map;
}
interface Type { readonly color?: string; readonly weight?: number; readonly mono?: boolean; readonly engraved?: boolean; readonly from?: 'left' | 'middle' }
export interface Words extends Mesh<PlaneGeometry, MeshBasicMaterial> { readonly wide: number }
/** Words printed on a plane. `high` is the size of the letters in the yard. */
export function words(to: Object3D, text: string, high: number, at: V, { color = '#ffffff', weight = 700, mono = false, engraved = false, from = 'middle' }: Type = {}): Words {
  const px = 80;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d')!;
  const font = engraved ? `400 ${px}px ${LETTERS}` : `${weight} ${px}px ${mono ? MONO : SANS}`;
  pen.font = font;
  canvas.width = Math.ceil(pen.measureText(text).width) + 8;
  canvas.height = Math.ceil(px * 1.4);
  const map = printed(canvas, font, () => {
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.font = font;
    pen.fillStyle = '#ffffff';
    pen.textBaseline = 'middle';
    pen.fillText(text, 4, canvas.height / 2, canvas.width - 8);
  });
  const wide = (canvas.width * high) / px;
  const plane = new PlaneGeometry(wide, (canvas.height * high) / px);
  if (from === 'left') plane.translate(wide / 2, 0, 0);
  const mesh = put(to, new Mesh(plane, new MeshBasicMaterial({ map, color, transparent: true, toneMapped: false, depthWrite: false, fog: false })), at) as unknown as Words & { wide: number };
  mesh.wide = wide;
  mesh.renderOrder = 2;
  return mesh;
}
export const fade = (what: { visible: boolean; material: Material }, much: number) => {
  what.visible = much > 0.01;
  what.material.opacity = clamp(much);
};

let soft: CanvasTexture | undefined;
/** A soft round patch: the light around a lamp, a flake of snow, a cloud of smoke. */
export function softly() {
  if (soft) return soft;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const pen = canvas.getContext('2d')!;
  const light = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [stop, much] of [[0, 1], [0.16, 0.6], [0.42, 0.16], [1, 0]] as const) light.addColorStop(stop, `rgb(255 255 255 / ${much})`);
  pen.fillStyle = light;
  pen.fillRect(0, 0, 128, 128);
  soft = new CanvasTexture(canvas);
  return soft;
}
/** Light in the air. */
export function halo(to: Object3D, color: string, size: number, much: number, at: V = [0, 0, 0]) {
  const one = put(to, new Sprite(new SpriteMaterial({ map: softly(), color, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: much, fog: false, toneMapped: false })), at);
  one.scale.setScalar(size);
  return one;
}
