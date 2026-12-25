/** The sky over the snow, with a large moon, and the snow that falls. When the time runs back, it falls up. */
import { AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, Mesh, NormalBlending, Points, ShaderMaterial, SphereGeometry, Vector3, type Object3D } from 'three';
import { rng } from '../../film/math.ts';
import type { World } from '../../home-film/worlds.ts';

/** Where the moon stands, seen from the clock. */
export const MOON = new Vector3(0.36, 0.3, -1).normalize();
const PAINT = `varying vec3 d; uniform vec3 top, low, moon; uniform float stars, time;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec3 v = normalize(d);
  float up = asin(clamp(v.y, -1., 1.)), az = atan(v.x, -v.z);
  vec3 c = mix(low, top, smoothstep(-.03, .5, up));
  vec2 g = vec2(az, up) * 46., q = fract(g) - .5, id = floor(g);
  float r = h(id);
  float star = smoothstep(.05 * fract(r * 91.) + .025, .0, length(q - (vec2(h(id + 3.1), h(id + 7.7)) - .5) * .7)) * step(.9, r) * (.7 + .3 * sin(time * .8 + r * 90.));
  c += star * stars * smoothstep(.06, .3, up);
  // a moon with soft dark seas, and its light around it
  float far = acos(clamp(dot(v, moon), -1., 1.));
  vec3 side = normalize(cross(moon, vec3(0, 1, 0)));
  vec2 m = vec2(dot(v, side), dot(v, cross(side, moon))) / .1;
  float seas = n(m * 1.7 + 4.) * .6 + n(m * 4.2 + 9.) * .4;
  float disc = smoothstep(.1008, .0985, far);
  vec3 lit = mix(vec3(.80, .83, .93), vec3(1., .985, .94), smoothstep(.34, .62, seas)) * (1. - .16 * smoothstep(.6, 1., far / .1));
  c += (vec3(.42, .56, 1.) * exp(-far * 5.2) * .5 + vec3(.8, .88, 1.) * exp(-max(far - .1, 0.) * 26.) * .3) * stars;
  c = mix(c, lit, disc * stars);
  gl_FragColor = vec4(c + (h(gl_FragCoord.xy) - .5) / 200., 1.);
}`;
/** Returns what sets the sky to a world. */
export function skyOf(to: Object3D): (world: World, clock: number) => void {
  const uniforms = { top: { value: new Color() }, low: { value: new Color() }, moon: { value: MOON }, stars: { value: 1 }, time: { value: 0 } };
  const dome = new Mesh(new SphereGeometry(230, 40, 28), new ShaderMaterial({ side: BackSide, depthWrite: false, fog: false, uniforms, vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: PAINT }));
  dome.renderOrder = -10;
  to.add(dome);
  return ({ top, low, stars }, clock) => {
    uniforms.top.value.setRGB(...top);
    uniforms.low.value.setRGB(...low);
    [uniforms.stars.value, uniforms.time.value] = [stars, clock];
  };
}

/** Flakes in a room of `size` around `at`. Returns what sets how far they have fallen, and how many there are. */
export function flakes(to: Object3D, many: number, size: readonly [number, number, number], at: Vector3, { high = 0.075, glow = false } = {}): (fallen: number, density: number, much: number) => void {
  const random = rng(77);
  const spots = new Float32Array(many * 3).map((_, i) => (random() - (i % 3 === 1 ? 0 : 0.5)) * size[i % 3]!);
  const own = new Float32Array(many).map(() => random());
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(spots, 3));
  shape.setAttribute('own', new BufferAttribute(own, 1));
  const uniforms = { fallen: { value: 0 }, tall: { value: size[1] }, px: { value: 1 }, much: { value: 1 } };
  const one = new Points(shape, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: glow ? AdditiveBlending : NormalBlending,
    vertexShader: `attribute float own; uniform float fallen, tall, px; varying float soft;
void main() {
  vec3 p = position;
  p.y = mod(p.y - fallen * (.7 + own * .6), tall);
  p.x += sin(fallen * (.5 + own * .7) + own * 40.) * .35;
  vec4 v = modelViewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * v;
  gl_PointSize = clamp(${high.toFixed(3)} * (.6 + own * .8) * px / -v.z, 1., 26.);
  soft = smoothstep(.4, 2.2, -v.z) * smoothstep(0., .8, p.y) * smoothstep(tall, tall - 1., p.y);
}`,
    fragmentShader: 'uniform float much; varying float soft; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(.93, .96, 1., smoothstep(1., .25, r) * soft * much); }',
  }));
  one.position.copy(at);
  one.frustumCulled = false;
  one.renderOrder = 4;
  to.add(one);
  return (fallen, density, much) => { [uniforms.fallen.value, uniforms.px.value, uniforms.much.value] = [fallen, density, much]; one.visible = much > 0.01; };
}
