/** The sky: one soft colour that gets lighter where it meets the snow, a moon, and a few stars. */
import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, type Object3D } from 'three';
import { halo } from '../../film/look.ts';
import { worldAt, type World } from '../worlds.ts';
import type { Act } from './stage.ts';

const PAINT = `varying vec3 d; uniform vec3 top, low; uniform float stars, time;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 v = normalize(d);
  float up = asin(clamp(v.y, -1., 1.)), az = atan(v.x, -v.z);
  vec3 c = mix(low, top, smoothstep(-.02, .46, up));
  vec2 g = vec2(az, up) * 46., q = fract(g) - .5, id = floor(g);
  float r = h(id);
  float star = smoothstep(.05 * fract(r * 91.) + .025, .0, length(q - (vec2(h(id + 3.1), h(id + 7.7)) - .5) * .7)) * step(.93, r) * (.7 + .3 * sin(time * .8 + r * 90.));
  c += star * stars * smoothstep(.06, .3, up);
  gl_FragColor = vec4(c + (h(gl_FragCoord.xy) - .5) / 220., 1.);
}`;
/** Returns what sets the sky to a world. */
export function skyOf(to: Object3D): (world: World, clock: number) => void {
  const uniforms = { top: { value: new Color() }, low: { value: new Color() }, stars: { value: 1 }, time: { value: 0 } };
  const dome = new Mesh(new SphereGeometry(190, 32, 24), new ShaderMaterial({ side: BackSide, depthWrite: false, fog: false, uniforms, vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: PAINT }));
  dome.renderOrder = -10;
  to.add(dome);
  const moon = [halo(to, '#9dbcff', 60, 0.4, [46, 33, -150]), halo(to, '#fffdf2', 13, 1, [46, 33, -150]), halo(to, '#fffdf2', 9, 1, [46, 33, -150])];
  return ({ top, low, stars }, clock) => {
    uniforms.top.value.setRGB(...top);
    uniforms.low.value.setRGB(...low);
    [uniforms.stars.value, uniforms.time.value] = [stars, clock];
    moon.forEach((one, i) => { one.material.opacity = stars * [0.4, 1, 1][i]!; });
  };
}
export function sky(to: Object3D): Act {
  const set = skyOf(to);
  return (t, clock) => set(worldAt(t), clock);
}
