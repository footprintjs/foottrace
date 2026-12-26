/** The time inside of the clock: a long spiral of minutes, light that rushes by, and mist where the record ends. */
import { AdditiveBlending, BackSide, BoxGeometry, Color, InstancedMesh, Matrix4, Mesh, NormalBlending, Quaternion, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, Vector3, type Camera, type Object3D } from 'three';
import { put, softly } from '../../film/look.ts';
import { rng, win } from '../../film/math.ts';
import { AXIS, DEEP } from '../plan.ts';
import { theBoot } from './snow.ts';

/** Where the last frame hangs, and a little more. */
const END = -205;

/** A spiral that goes on for ever: two lines with sixty short ones between them in each turn, and ten prints beside them, as on the large dial. */
const SPIRAL = `varying vec3 d; uniform sampler2D boot; uniform float deep, eve, much, px, mist, time;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float line(float at, float thick, float w) { return 1. - smoothstep(thick, thick + w * 1.5, abs(at)); }
void main() {
  vec3 v = normalize(d);
  float th = acos(clamp(-v.z, -1., 1.)), ph = atan(v.y, v.x) / 6.2831853;
  const float K = .62;
  float far = log(tan(min(th, 2.6) * .5) + 1e-4);
  float s = far / K - ph + deep;
  float w = px / max(sin(th), .002) / K; // how much of a turn is one pixel
  float f = fract(s);
  float fades = 1. - smoothstep(.06, .4, w);
  float ticks = abs(fract(ph * 60. + .5) - .5) / 60. * 6.2831853 * K; // measured like f
  float five = abs(fract(ph * 12. + .5) - .5) / 12. * 6.2831853 * K;
  float track = line(f - .2, .003, w) + line(f - .3, .003, w) + line(ticks, .003, w) * step(.2, f) * step(f, .3) * .7 + line(five, .007, w) * step(.2, f) * step(f, .3);
  // ten prints in a turn, and each of them goes along the spiral
  float cell = fract(ph * 10.) - .5, one = floor(ph * 10. + 10.);
  vec2 at = vec2(-cell / 10. * 6.2831853 * K, f - .62 - (mod(one, 2.) - .5) * .13) / vec2(.36, .225) + .5;
  vec4 b = texture2D(boot, vec2(at.x, mod(one, 2.) > .5 ? 1. - at.y : at.y));
  float print = smoothstep(.52, .82, b.b) * step(abs(at.x - .5), .49) * step(abs(at.y - .5), .49);
  vec3 night = mix(vec3(.030, .014, .006), vec3(.27, .135, .050), exp(-th * 2.1)), dusk = mix(vec3(.036, .008, .006), vec3(.31, .075, .035), exp(-th * 2.1));
  vec3 c = mix(night, dusk, eve);
  c += mix(vec3(1., .66, .30), vec3(1., .40, .20), eve) * exp(-th * 7.5) * .46;
  c = mix(c, vec3(.30, .235, .17), mist * .8 * (1. - smoothstep(.2, 1.5, th) * .6));
  float rim = smoothstep(.10, .5, th) * (1. - smoothstep(1.0, 1.9, th) * .6);
  c += mix(vec3(1., .70, .30), vec3(1., .62, .40), eve) * (track * .32 + print * .26) * fades * rim * much * (1. - mist * .75);
  gl_FragColor = vec4(c + (h(gl_FragCoord.xy) - .5) / 160., 1.);
}`;
/** It goes along with the eye, so it is always as far away as the sky. Returns what sets it. */
export function spiral(to: Object3D): (eye: Camera, does: { readonly eve: number; readonly much: number; readonly mist: number; readonly clock: number; readonly px: number }) => void {
  const uniforms = { boot: { value: theBoot() }, deep: { value: 0 }, eve: { value: 0 }, much: { value: 1 }, mist: { value: 0 }, time: { value: 0 }, px: { value: 0.001 } };
  const dome = new Mesh(new SphereGeometry(50, 48, 32), new ShaderMaterial({ side: BackSide, depthWrite: false, depthTest: false, fog: false, uniforms, vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: SPIRAL }));
  dome.renderOrder = -20;
  dome.frustumCulled = false;
  to.add(dome);
  return (eye, { eve, much, mist, clock, px }) => {
    dome.position.copy(eye.position);
    // the way in moves the spiral, and it never quite stands still
    uniforms.deep.value = eye.position.z * 0.034 - clock * 0.006;
    [uniforms.eve.value, uniforms.much.value, uniforms.mist.value, uniforms.time.value, uniforms.px.value] = [eve, much, mist, clock, px];
  };
}

/** Thin lights along the way. They are dots when we stand still, and long lines when we fly. */
export function streaks(to: Object3D, many: number): (pace: number, eve: number) => void {
  const random = rng(5);
  const uniforms = { reach: { value: 0 }, warm: { value: new Color('#ffdf9e') }, much: { value: 1 } };
  const shape = new BoxGeometry(0.018, 0.018, 1);
  const all = new InstancedMesh(shape, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: `uniform float reach; varying float soft, along;
void main() {
  vec3 p = position; along = p.z + .5; p.z *= .02 + reach;
  vec4 v = modelViewMatrix * instanceMatrix * vec4(p, 1.);
  soft = smoothstep(.4, 4., -v.z) * (1. - smoothstep(22., 62., -v.z));
  gl_Position = projectionMatrix * v;
}`,
    fragmentShader: 'uniform vec3 warm; uniform float much; varying float soft, along; void main() { gl_FragColor = vec4(warm, soft * much * (.25 + .75 * along)); }',
  }), many);
  const spin = new Quaternion();
  for (let i = 0; i < many; i++) {
    const [a, r] = [random() * Math.PI * 2, 3.1 + random() ** 1.6 * 9];
    all.setMatrixAt(i, new Matrix4().compose(new Vector3(Math.cos(a) * r, AXIS + Math.sin(a) * r, -4 + random() * END), spin, new Vector3(1, 1, 1)));
  }
  all.frustumCulled = false;
  all.renderOrder = 6;
  to.add(all);
  return (pace, eve) => {
    uniforms.reach.value = pace * 11;
    uniforms.warm.value.set('#ffe6bd').lerp(new Color('#ffb994'), eve);
    uniforms.much.value = 0.16 + pace * 0.7;
  };
}

/** Banks of mist between the two records. We go through them, so each one leaves before it reaches the eye. */
export function banks(to: Object3D): (eye: number) => void {
  const [from, until] = [DEEP[6]! - 7, DEEP[5]! + 9];
  const random = rng(31);
  const all = Array.from({ length: 9 }, (_, i) => {
    const one = put(to, new Sprite(new SpriteMaterial({ map: softly(), color: '#b89c7e', blending: NormalBlending, transparent: true, depthWrite: false, fog: false })), [(random() - 0.5) * 5, AXIS + (random() - 0.5) * 3.4, from + ((until - from) * i) / 8]);
    one.scale.set(15 + random() * 8, 9 + random() * 5, 1);
    one.renderOrder = 3;
    return one;
  });
  return (eye) => {
    for (const one of all) {
      const far = eye - one.position.z;
      one.material.opacity = 0.5 * win(1.5, 8, far) * (1 - win(26, 44, far));
      one.visible = one.material.opacity > 0.01;
    }
  };
}
