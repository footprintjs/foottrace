/**
 * One boot, pressed into the snow. Its shape is computed, so that the film can press as many as it needs. A boot is 2 long and looks along +u; v goes across it.
 */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat } from 'three';
import { clamp } from './math.ts';

const EDGE = [[-1.0, .02], [-.965, .17], [-.83, .265], [-.56, .29], [-.27, .25], [.03, .265], [.33, .345], [.62, .365], [.85, .275], [.975, .11], [.995, -.04], [.94, -.19], [.76, -.31], [.5, -.335], [.24, -.27], [-.02, -.2], [-.27, -.2], [-.56, -.26], [-.83, -.245], [-.965, -.14]] as const;
const FINE = 4;
/** The edge of the sole, all around. */
export const SOLE = EDGE.flatMap((b, i) => {
  const [a, c, d] = [EDGE.at(i - 1)!, EDGE[(i + 1) % EDGE.length]!, EDGE[(i + 2) % EDGE.length]!];
  // Catmull and Rom's curve: it goes through every point
  return Array.from({ length: FINE }, (_, k) => k / FINE).map((t) => [0, 1].map((q) => 0.5 * (2 * b[q]! + (c[q]! - a[q]!) * t + (2 * a[q]! - 5 * b[q]! + 4 * c[q]! - d[q]!) * t * t + (3 * b[q]! - a[q]! - 3 * c[q]! + d[q]!) * t ** 3)) as [number, number]);
});
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** How far a point is from the edge of the boot. Inside it is negative. */
function fromEdge(u: number, v: number) {
  let [near, inside] = [Infinity, false];
  for (let i = 0; i < SOLE.length; i++) {
    const [[ax, ay], [bx, by]] = [SOLE[i]!, SOLE[(i + 1) % SOLE.length]!];
    const [ex, ey] = [bx - ax, by - ay];
    const t = clamp(((u - ax) * ex + (v - ay) * ey) / (ex * ex + ey * ey));
    near = Math.min(near, (u - ax - t * ex) ** 2 + (v - ay - t * ey) ** 2);
    if (ay > v !== by > v && u < (ex * (v - ay)) / ey + ax) inside = !inside;
  }
  return inside ? -Math.sqrt(near) : Math.sqrt(near);
}
/** How high the snow is there, when it was flat before. */
export function pressed(u: number, v: number, d = fromEdge(u, v)) {
  const arch = smooth(-0.46, -0.36, u) * (1 - smooth(-0.1, 0.02, u));
  const bars = u > -0.1 ? Math.cos(((u + 0.35 * Math.abs(v)) * 2 * Math.PI) / 0.235) : Math.cos(((u - 0.35 * Math.abs(v)) * 2 * Math.PI) / 0.2);
  const floor = -(0.4 - 0.13 * arch + 0.05 * smooth(0.55, 1, u)) + 0.11 * smooth(0.1, 0.62, bars) * (1 - smooth(-0.11, -0.05, d)) * (1 - arch);
  const wall = 1 - smooth(-0.1, 0.012, d);
  return floor * wall + (d > -0.02 ? 0.034 * Math.exp(-(((d - 0.1) / 0.085) ** 2)) * (1 - wall) : 0);
}

/** The part of the ground that one print covers, and how steep its walls can be. */
export const PRINT = { long: 3.2, wide: 2, steep: 5 };
/** One print as a picture: how steep it is along the boot and across it, how deep, and how near. */
export function bootMap() {
  const [w, h] = [320, 200];
  const [du, dv] = [PRINT.long / w, PRINT.wide / h];
  const at = (i: number, j: number) => [(i + 0.5) * du - PRINT.long / 2, (j + 0.5) * dv - PRINT.wide / 2] as const;
  const [edge, high] = [new Float32Array(w * h), new Float32Array(w * h)];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const [u, v] = at(i, j);
    edge[j * w + i] = fromEdge(u, v);
    high[j * w + i] = pressed(u, v, edge[j * w + i]);
  }
  const bytes = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i;
    const [left, right, down, up] = [j * w + Math.max(0, i - 1), j * w + Math.min(w - 1, i + 1), Math.max(0, j - 1) * w + i, Math.min(h - 1, j + 1) * w + i];
    const steep = (a: number, b: number, d: number) => clamp((high[b]! - high[a]!) / (2 * d) / PRINT.steep / 2 + 0.5);
    bytes.set([steep(left, right, du), steep(down, up, dv), clamp(-high[k]! / 0.5), 1 - smooth(0, 0.56, edge[k]!)].map((one) => Math.round(one * 255)), k * 4);
  }
  const map = new DataTexture(bytes, w, h, RGBAFormat);
  [map.magFilter, map.minFilter, map.generateMipmaps, map.anisotropy, map.needsUpdate] = [LinearFilter, LinearMipmapLinearFilter, true, 8, true];
  return map;
}
