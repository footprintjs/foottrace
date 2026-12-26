/** Old waxed wood, and plain: one warm colour, on a surface that was planed by hand, so that the light does not lie on it quite evenly. It has no rings and no fibres, which would take the eye away from the dial and from the words. */
import { MeshStandardMaterial } from 'three';

const PLANED = `
float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }`;
/** `glow` is how much light it gives of its own. */
function wood(color: string, { rough = 0.62, glow = 0.12 }: { readonly rough?: number; readonly glow?: number } = {}): MeshStandardMaterial {
  const one = new MeshStandardMaterial({ color, roughness: rough, metalness: 0, emissive: color, emissiveIntensity: glow });
  one.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWood;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWood = position.xy + position.z * .7;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vWood;${PLANED}`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb *= .9 + .2 * wn(vWood * .34);')
      .replace('#include <normal_fragment_maps>', 'vec2 wp = vWood * vec2(1.5, .45); float wa = wn(wp); normal = normalize(normal + vec3(wa - wn(wp + vec2(.3, 0.)), wa - wn(wp + vec2(0., .3)), 0.) * .16);');
  };
  one.customProgramCacheKey = () => 'wood';
  return one;
}
export const WOOD = {
  body: wood('#432415', { glow: 0.06 }), dark: wood('#25120a', { rough: 0.54, glow: 0.06 }), trim: wood('#54301c', { rough: 0.54, glow: 0.06 }), ring: wood('#2a1610', { rough: 0.46, glow: 0.06 }),
  /** The back of the case. Warm light falls on it. */
  back: wood('#6a3819', { rough: 0.7, glow: 0.32 }),
} as const;
