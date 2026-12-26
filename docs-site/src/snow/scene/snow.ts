/** The snow, and the tracks in it. A lit track gives its own light, as if a lamp stood in it. */
import { AdditiveBlending, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3, type Object3D, type WebGLProgramParametersWithUniforms } from 'three';
import { PRINT, bootMap } from '../../film/boot.ts';
import { put, softly, type V } from '../../film/look.ts';
import { EVENING, NIGHT, depth, high, light, type Print } from '../plan.ts';
import type { Act } from './stage.ts';

const SNOW = '#eef3ff';
/** The prints are larger than those of a person would be, because each one stands for a step. */
const SIZE = 1.3;
/** Grains, so that the snow is not as smooth as paper. The ground and the prints have the same ones, so no print has an edge. */
const GRAIN = `
float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }
vec3 grain(vec2 p, float far) { float much = .10 * (1. - smoothstep(14., 60., far)); return vec3(gn(p * 7.) - gn(p * 7. + vec2(.6, 0.)), 0., gn(p * 7.) - gn(p * 7. + vec2(0., .6))) * much + vec3(gn(p * 1.3) - gn(p * 1.3 + vec2(.5, 0.)), 0., gn(p * 1.3) - gn(p * 1.3 + vec2(0., .5))) * .10; }`;
const GRAINS = 'normal = normalize(normal + mat3(viewMatrix) * grain(vYard, length(vViewPosition)));';
/** Adds to what the library writes for a matte colour. Each part goes in after the line that it names. */
const weave = (material: MeshLambertMaterial, vertex: readonly (readonly [string, string])[], fragment: readonly (readonly [string, string])[], uniforms: Record<string, { value: unknown }> = {}) => {
  material.customProgramCacheKey = () => JSON.stringify([vertex, fragment]); // else two materials with other words here would share one program
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    for (const [line, more] of vertex) shader.vertexShader = shader.vertexShader.replace(line, `${line}\n${more}`);
    for (const [line, more] of fragment) shader.fragmentShader = shader.fragmentShader.replace(line, `${line}\n${more}`);
  };
};

export function ground(to: Object3D) {
  const shape = new PlaneGeometry(2, 2, 220, 120).rotateX(-Math.PI / 2);
  const spots = shape.attributes.position!;
  for (let i = 0; i < spots.count; i++) {
    // most of the points are where the tracks are
    const [u, v] = [spots.getX(i), spots.getZ(i)];
    const [x, z] = [-1 + 34 * u + 130 * u ** 5, -4 + 18 * v + (v < 0 ? 120 : 26) * v ** 5];
    spots.setXYZ(i, x, high(x, z), z);
  }
  shape.computeVertexNormals();
  const material = new MeshLambertMaterial({ color: SNOW });
  weave(material, [['#include <common>', 'varying vec2 vYard;'], ['#include <begin_vertex>', 'vYard = position.xz;']], [['#include <common>', `varying vec2 vYard;${GRAIN}`], ['#include <normal_fragment_maps>', GRAINS]]);
  put(to, new Mesh(shape, material)).receiveShadow = true;
}

/** Turns a flat thing as the snow lies there, and as the boot looks. */
function lay({ x, z, turn }: Print, up: number) {
  const steep = new Vector3(high(x - 0.6, z) - high(x + 0.6, z), 1.2, high(x, z - 0.6) - high(x, z + 0.6)).normalize();
  const lies = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), steep).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn));
  return new Matrix4().compose(new Vector3(x, high(x, z) + up, z), lies, new Vector3(SIZE, 1, SIZE));
}

/** The light in a print: at its edge, on its floor and on its walls, and what it throws into the air. */
export interface Glow { readonly edge: V; readonly floor: V; readonly wall: V; readonly air: string; readonly much: number }
const AMBER: Glow = { edge: [1, 0.36, 0.03], floor: [0.86, 0.27, 0.012], wall: [1.6, 0.72, 0.1], air: '#ff8a1c', much: 0.62 };
const vec = (all: V) => `vec3(${all.map((one) => one.toFixed(3)).join(', ')})`;

/** Presses prints into the snow. Returns what sets how deep one is, and how much light is in it. */
export function prints(to: Object3D, all: readonly Print[], { edge, floor, wall, air, much: strong }: Glow = AMBER) {
  const shape = new PlaneGeometry(PRINT.long, PRINT.wide).rotateX(-Math.PI / 2);
  const look = new InstancedBufferAttribute(new Float32Array(all.length * 3), 3); // how deep, how much light, which foot
  shape.setAttribute('look', look);
  const material = new MeshLambertMaterial({ color: SNOW, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  weave(material, [
    ['#include <common>', 'attribute vec3 look; varying vec3 vLook; varying vec2 vAt; varying vec2 vYard; varying vec3 vAlong; varying vec3 vAcross;'],
    ['#include <begin_vertex>', `vLook = look; vAt = vec2(uv.x, look.z > 0. ? 1. - uv.y : uv.y); vYard = (instanceMatrix * vec4(position, 1.)).xz;
      vAlong = normalize(normalMatrix * mat3(instanceMatrix) * vec3(1., 0., 0.)); vAcross = normalize(normalMatrix * mat3(instanceMatrix) * vec3(0., 0., -look.z));`],
  ], [
    ['#include <common>', `uniform sampler2D boot; varying vec3 vLook; varying vec2 vAt; varying vec2 vYard; varying vec3 vAlong; varying vec3 vAcross;${GRAIN}`],
    ['#include <map_fragment>', 'vec4 b = texture2D(boot, vAt); float deep = b.b * vLook.x; diffuseColor.rgb *= 1. - .62 * smoothstep(.05, .85, deep); diffuseColor.a = smoothstep(.02, .3, b.a) * smoothstep(0., .08, vLook.x);'],
    ['#include <normal_fragment_maps>', `${GRAINS} vec2 s = (b.rg * 2. - 1.) * ${PRINT.steep.toFixed(1)} * vLook.x; normal = normalize(normal - vAlong * s.x - vAcross * s.y);`],
    ['#include <emissivemap_fragment>', `float in_ = smoothstep(.06, .4, b.b); float wall = smoothstep(.3, 1.6, length(s));
      totalEmissiveRadiance += vLook.y * mix(${vec(edge)} * .62 * b.a * b.a, mix(${vec(floor)}, ${vec(wall)}, wall * .75 + .1 * s.x), in_);
      diffuseColor.rgb *= 1. - .85 * in_ * vLook.y;`],
  ], { boot: { value: bootMap() } });
  const pressed = new InstancedMesh(shape, material, all.length);
  // the light that a print throws on the snow around it
  const glow = new InstancedMesh(new PlaneGeometry(6.4, 4.8).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: softly(), color: air, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, fog: false }), all.length);
  all.forEach((one, i) => pressed.setMatrixAt(i, lay(one, 0.03)));
  for (const one of [pressed, glow]) {
    one.frustumCulled = false;
    to.add(one);
  }
  glow.renderOrder = 1;
  pressed.receiveShadow = true;
  glow.material.opacity = strong;
  const [flat, none] = [all.map((one) => lay(one, 0.12)), new Matrix4().makeScale(0, 0, 0)];
  return (n: number, deep: number, much: number) => {
    look.setXYZ(n, deep, much, all[n]!.left ? -1 : 1);
    glow.setMatrixAt(n, much > 0.01 ? flat[n]!.clone().scale(new Vector3(0.5 + much * 0.5, 1, 0.5 + much * 0.5)) : none);
    look.needsUpdate = glow.instanceMatrix.needsUpdate = true;
  };
}

export function snow(to: Object3D, shine?: Glow): Act {
  ground(to);
  const all = [...NIGHT.map((one, i) => ({ one, i, night: true })), ...EVENING.map((one, i) => ({ one, i, night: false }))];
  const set = prints(to, all.map(({ one }) => one), shine);
  return (t, clock) => all.forEach(({ one, i, night }, n) => set(n, depth(one, t), light(i, night, t) * (0.93 + 0.07 * Math.sin(clock * 1.3 + n * 1.7))));
}
