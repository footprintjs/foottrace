/** Snow, and the prints in it. A print that is lit gives its own light, as if a lamp stood in it. */
import { AdditiveBlending, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3, type DataTexture, type Object3D, type WebGLProgramParametersWithUniforms } from 'three';
import { PRINT, bootMap } from '../../film/boot.ts';
import { softly } from '../../film/look.ts';

const SNOW = '#f6f2ea';
/** Grains, so that the snow is not as smooth as paper. The ground and the prints have the same ones, so no print has an edge. */
const GRAIN = `
float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }
vec3 grain(vec2 p, float far) { float much = .10 * (1. - smoothstep(14., 60., far)); return vec3(gn(p * 7.) - gn(p * 7. + vec2(.6, 0.)), 0., gn(p * 7.) - gn(p * 7. + vec2(0., .6))) * much + vec3(gn(p * 1.3) - gn(p * 1.3 + vec2(.5, 0.)), 0., gn(p * 1.3) - gn(p * 1.3 + vec2(0., .5))) * .10; }`;
const GRAINS = 'normal = normalize(normal + mat3(viewMatrix) * grain(vYard, length(vViewPosition)));';
/** Adds to what the library writes for a matte colour. Each part goes in after the line that it names. */
export const weave = (material: MeshLambertMaterial, vertex: readonly (readonly [string, string])[], fragment: readonly (readonly [string, string])[], uniforms: Record<string, { value: unknown }> = {}) => {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    for (const [line, more] of vertex) shader.vertexShader = shader.vertexShader.replace(line, `${line}\n${more}`);
    for (const [line, more] of fragment) shader.fragmentShader = shader.fragmentShader.replace(line, `${line}\n${more}`);
  };
};
/** The matter of a snowy ground. With `rock`, what looks down is earth. */
export function snowy(rock = false) {
  const material = new MeshLambertMaterial({ color: SNOW });
  weave(material, [['#include <common>', 'varying vec2 vYard; varying float vUp;'], ['#include <begin_vertex>', 'vYard = (modelMatrix * vec4(position, 1.)).xz; vUp = normal.y;']], [
    ['#include <common>', `varying vec2 vYard; varying float vUp;${GRAIN}`],
    ['#include <map_fragment>', rock ? 'diffuseColor.rgb = mix(vec3(.27, .155, .075), diffuseColor.rgb, smoothstep(.12, .42, vUp + (gn(vYard * 5.) - .5) * .3));' : ''],
    ['#include <normal_fragment_maps>', GRAINS],
  ]);
  return material;
}

let boot: DataTexture | undefined;
/** One print as a picture. It is made once, for all who press or draw one. */
export const theBoot = () => (boot ??= bootMap());
/** One print. `turn` is the way it looks: 0 is to the right, and more goes away from us. */
export interface Print { readonly x: number; readonly y: number; readonly z: number; readonly turn: number; readonly left: boolean; readonly size: number; /** Straight up from the ground, where it lies on a slope. */ readonly up?: Vector3 }
const lay = ({ x, y, z, turn, size, up = new Vector3(0, 1, 0) }: Print, over: number) => {
  const lies = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), up).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn));
  return new Matrix4().compose(new Vector3(x, y + over, z), lies, new Vector3(size, 1, size));
};
/** Presses prints into the snow. Returns what sets how deep one is, how much light is in it, and how far it has sunk with its ground. */
export function prints(to: Object3D, all: readonly Print[]): (n: number, deep: number, much: number, sunk?: number) => void {
  const shape = new PlaneGeometry(PRINT.long, PRINT.wide).rotateX(-Math.PI / 2);
  const look = new InstancedBufferAttribute(new Float32Array(all.length * 3), 3); // how deep, how much light, which foot
  shape.setAttribute('look', look);
  const material = new MeshLambertMaterial({ color: SNOW, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  weave(material, [
    ['#include <common>', 'attribute vec3 look; varying vec3 vLook; varying vec2 vAt; varying vec2 vYard; varying vec3 vAlong; varying vec3 vAcross;'],
    ['#include <begin_vertex>', `vLook = look; vAt = vec2(uv.x, look.z > 0. ? 1. - uv.y : uv.y); vYard = (modelMatrix * instanceMatrix * vec4(position, 1.)).xz;
      vAlong = normalize(normalMatrix * mat3(instanceMatrix) * vec3(1., 0., 0.)); vAcross = normalize(normalMatrix * mat3(instanceMatrix) * vec3(0., 0., -look.z));`],
  ], [
    ['#include <common>', `uniform sampler2D boot; varying vec3 vLook; varying vec2 vAt; varying vec2 vYard; varying vec3 vAlong; varying vec3 vAcross;${GRAIN}`],
    ['#include <map_fragment>', 'vec4 b = texture2D(boot, vAt); float deep = b.b * vLook.x; diffuseColor.rgb *= 1. - .62 * smoothstep(.05, .85, deep); diffuseColor.a = smoothstep(.02, .3, b.a) * smoothstep(0., .08, vLook.x);'],
    ['#include <normal_fragment_maps>', `${GRAINS} vec2 s = (b.rg * 2. - 1.) * ${PRINT.steep.toFixed(1)} * vLook.x; normal = normalize(normal - vAlong * s.x - vAcross * s.y);`],
    ['#include <emissivemap_fragment>', `float in_ = smoothstep(.06, .4, b.b); float wall = smoothstep(.3, 1.6, length(s));
      totalEmissiveRadiance += vLook.y * mix(vec3(1., .36, .03) * .62 * b.a * b.a, mix(vec3(.86, .27, .012), vec3(1.6, .72, .10), wall * .75 + .1 * s.x), in_);
      diffuseColor.rgb *= 1. - .85 * in_ * vLook.y;`],
  ], { boot: { value: theBoot() } });
  const pressed = new InstancedMesh(shape, material, all.length);
  // the light that a print throws on the snow around it
  const glow = new InstancedMesh(new PlaneGeometry(6.4, 4.8).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: softly(), color: '#ff8a1c', transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, fog: false, opacity: 0.62 }), all.length);
  for (const one of [pressed, glow]) { one.frustumCulled = false; to.add(one); }
  glow.renderOrder = 1;
  pressed.receiveShadow = true;
  const none = new Matrix4().makeScale(0, 0, 0);
  const down = new Matrix4();
  return (n, deep, much, sunk = 0) => {
    look.setXYZ(n, deep, much, all[n]!.left ? -1 : 1);
    down.makeTranslation(0, -sunk, 0);
    pressed.setMatrixAt(n, deep > 0.01 ? down.clone().multiply(lay(all[n]!, 0.03)) : none);
    glow.setMatrixAt(n, much > 0.01 ? down.clone().multiply(lay(all[n]!, 0.1)).scale(new Vector3(0.5 + much * 0.5, 1, 0.5 + much * 0.5)) : none);
    look.needsUpdate = pressed.instanceMatrix.needsUpdate = glow.instanceMatrix.needsUpdate = true;
  };
}
