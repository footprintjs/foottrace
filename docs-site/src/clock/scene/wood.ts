/** Old waxed wood. The rings of the tree and its fibres are computed, so there is no picture to load. */
import { Color, MeshStandardMaterial } from 'three';

const GRAIN = `
float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }`;
interface Cut { /** The way the fibres go. */ readonly along?: 'x' | 'y'; readonly rough?: number; /** How wide each board is, or 0 for one piece. */ readonly boards?: number; /** More is a smaller grain. */ readonly fine?: number; readonly seed?: number; /** How much light it gives of its own. */ readonly glow?: number }
/** `light` and `dark` are the two colours of the rings. */
export function wood(light: string, dark: string, { along = 'y', rough = 0.52, boards = 0, fine = 1, seed = 0, glow = 0 }: Cut = {}): MeshStandardMaterial {
  const one = new MeshStandardMaterial({ color: '#ffffff', roughness: rough, metalness: 0 });
  one.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { woodLight: { value: new Color(light) }, woodDark: { value: new Color(dark) }, woodGlow: { value: glow } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWood;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWood = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWood; uniform vec3 woodLight, woodDark; uniform float woodGlow;${GRAIN}`)
      .replace('#include <map_fragment>', `
        vec2 w = ${along === 'y' ? 'vec2(vWood.x + vWood.z * .7, vWood.y)' : 'vec2(vWood.y + vWood.z * .7, vWood.x)'} * ${fine.toFixed(2)} + ${seed.toFixed(1)};
        ${boards ? `float b = w.x / ${boards.toFixed(2)}, id = floor(b); w += vec2(id * 3.7, id * 9.1); float gap = smoothstep(0., .035, .5 - abs(fract(b) - .5));` : 'float gap = 1., id = 0.;'}
        float bend = wn(vec2(w.x * 1.6, w.y * .55)) * 1.7 + wn(vec2(w.x * 4., w.y * .9)) * .35;
        float rings = pow(.5 + .5 * sin((w.x * 2.2 + bend) * 11.), 1.6);
        float fibre = wn(vec2(w.x * 90., w.y * 3.)) * .6 + wn(vec2(w.x * 210., w.y * 7.)) * .4;
        float much = clamp(rings * .55 + fibre * .42 + wn(w * vec2(1.2, .5)) * .3 - .12 ${boards ? '+ (wh(vec2(id, 3.)) - .5) * .3' : ''}, 0., 1.);
        diffuseColor.rgb = mix(woodDark, woodLight, much) * mix(.22, 1., gap);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * woodGlow;');
  };
  one.customProgramCacheKey = () => ['wood', along, boards, fine, seed].join();
  return one;
}
/** The woods of the clock. The grain is made for a case that is about 20 high. */
export const WOOD = {
  body: wood('#8a5229', '#341a0c', { boards: 1.9, fine: 0.5, glow: 0.12 }), dark: wood('#5e3318', '#1f0e06', { fine: 0.5, rough: 0.44, seed: 4, glow: 0.12 }),
  trim: wood('#a56a36', '#4c2811', { along: 'x', fine: 0.5, rough: 0.42, seed: 2, glow: 0.12 }), ring: wood('#7d4520', '#2a1308', { fine: 0.6, rough: 0.34, seed: 5, glow: 0.12 }),
  /** The back of the case. Warm light falls on it. */
  back: wood('#c07a35', '#5b2c10', { boards: 1.3, fine: 0.6, rough: 0.6, seed: 9, glow: 0.62 }),
} as const;
