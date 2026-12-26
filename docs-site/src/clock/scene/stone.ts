/** What the tower is built of: old stone in large blocks, slate, and iron that was painted black. The night makes the stone cold and grey, so that the lit dial is the only bright and warm thing on it. */
import { MeshStandardMaterial } from 'three';
import { ledges } from './ledges.ts';

const NOISE = `
float sh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(sh(i), sh(i + vec2(1, 0)), f.x), mix(sh(i + vec2(0, 1)), sh(i + vec2(1, 1)), f.x), f.y); }
// how a surface leans when it is a little higher here than there
vec3 rough(vec3 at, vec3 n, float high) { vec3 sx = dFdx(at), sy = dFdy(at), a = cross(sy, n), b = cross(n, sx); float det = dot(sx, a); return normalize(abs(det) * n - sign(det) * (dFdx(high) * a + dFdy(high) * b)); }`;
interface Look {
  readonly rough?: number;
  /** How much light it gives of its own. */
  readonly glow?: number;
  /** How much of the light of the dial it takes, and of the lamps that shine up at it from its ledges. */
  readonly near?: number; readonly lamps?: number;
  /** How wide and how high its stones are, and how much one differs from the next. */
  readonly blocks?: readonly [wide: number, high: number, differ: number];
  /** Snow stays on what looks up. */
  readonly snow?: boolean;
}
const float = (n: number) => n.toFixed(4);
/** The middle of the dial is at 0, and the ground is far below it. */
function stone(color: string, { rough = 0.92, glow = 0.05, near = 0, lamps = 0, blocks, snow = false }: Look = {}): MeshStandardMaterial {
  const one = new MeshStandardMaterial({ color, roughness: rough, metalness: 0, emissive: color, emissiveIntensity: glow, envMapIntensity: 0.12 });
  one.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStone, vLooks;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = position; vLooks = normal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vStone, vLooks;${NOISE}`)
      .replace('#include <map_fragment>', `
vec3 n0 = normalize(vLooks);
vec2 level = normalize(n0.xz + vec2(1e-5));
vec2 at = vec2(dot(vStone.xz, vec2(level.y, -level.x)), vStone.y);
float wall = 1. - smoothstep(.55, .8, abs(n0.y));
float tall = 0., cloudy = sn(at * .31 + level * 3.), grain = sn(at * 5.3);
float tone = .78 + .3 * cloudy + .08 * grain;
${blocks ? `vec2 size = vec2(${float(blocks[0])}, ${float(blocks[1])}), b = at / size;
float line = floor(b.y);
b.x += .5 * mod(line, 2.) + (sh(vec2(line, 3.)) - .5) * .34;
vec2 which = vec2(floor(b.x), line), gaps = min(fract(b), 1. - fract(b)) * size;
float gap = min(gaps.x, gaps.y), px = fwidth(at.y) + fwidth(at.x);
float seen = wall * (1. - smoothstep(.08, .3, px));
float joint = (1. - smoothstep(.012, .045 + px, gap)) * seen;
tone *= 1. + (sh(which + 7.) - .5) * ${float(blocks[2])} * wall;
tone *= 1. - .32 * joint;
tall = smoothstep(0., .07, gap) * .028 * seen;` : ''}
${blocks ? 'tall += grain * .014 * wall;' : ''}
// rain and soot have run down from each ledge, and it is dark right under one
float runs = sn(vec2(at.x * 2.6, at.y * .13)) * .65 + sn(vec2(at.x * 7.1, at.y * .4)) * .35;
float under = 0.;
${ledges.map((y) => `under += step(vStone.y, ${float(y)}) * (exp((vStone.y - ${float(y)}) * 2.6) * .5 + exp((vStone.y - ${float(y)}) * .42) * .34 * smoothstep(.35, .75, runs));`).join('\n')}
tone *= 1. - clamp(under, 0., .72) * wall;
// and beside the round frame
float away = length(vStone.xy), front = step(-1.1, vStone.z) * step(.5, n0.z);
tone *= 1. - .5 * front * exp(-max(away - 5.45, 0.) * 2.1) * step(5.2, away);
diffuseColor.rgb *= tone;
${snow ? 'float lies = smoothstep(.34, .74, n0.y + (sn(vStone.xz * 1.7 + vStone.y) - .5) * .42); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.80, .84, .92), lies);' : 'float lies = 0.;'}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = rough(-vViewPosition, normal, tall * (1. - lies));')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
vec3 to = normalize(vec3(-vStone.xy, 1.4 - vStone.z));
float faces = max(0., dot(normalize(vLooks), to));
totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .88, .70) * faces * faces * exp(-max(away - 4.6, 0.) * .3) * step(-1.6, vStone.z) * ${float(near)};
float lamp = max(0., .42 - n0.y * .75) * (.55 + .45 * n0.z);
totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .60, .27) * lamp * (${ledges.map((y) => `step(${float(y)}, vStone.y) * exp((${float(y)} - vStone.y) * .62)`).join(' + ')} + exp((-21.86 - vStone.y) * .2)) * ${float(lamps)};`);
  };
  one.customProgramCacheKey = () => `stone ${[near, lamps, blocks, snow]}`;
  return one;
}
export const STONE = {
  body: stone('#77808f', { near: 0.9, lamps: 0.62, blocks: [1.36, 0.62, 0.2], snow: true }), trim: stone('#959cab', { near: 1, lamps: 0.7, blocks: [2.1, 0.94, 0.12], snow: true }),
  slate: stone('#2b3650', { rough: 0.55, glow: 0.1, blocks: [0.5, 0.36, 0.5], snow: true }),
  /** Iron, painted black. */
  iron: stone('#11151f', { rough: 0.4, glow: 0.08, near: 0.25 }),
  /** The wall behind the pendulum. Warm light falls on it. */
  back: stone('#8a5a2c', { glow: 0.42 }),
} as const;
