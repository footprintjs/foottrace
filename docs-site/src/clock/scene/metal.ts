/** Metal, and the room that it mirrors. Without something to mirror, metal is only grey. */
import { BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, MeshStandardMaterial, PMREMGenerator, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry, type Texture, type WebGLRenderer } from 'three';

const metal = (color: string, roughness = 0.22, glow = 0) => new MeshStandardMaterial({ color, metalness: 1, roughness, emissive: color, emissiveIntensity: glow });
/** One material for each colour, so that what stands still can be welded into one piece. */
export const METAL = {
  brass: metal('#e2a744'), old: metal('#a8742c', 0.34), gold: metal('#ffce6b', 0.16, 0.1), rose: metal('#dd8a63', 0.26), steel: metal('#9fb0d8', 0.24), dark: metal('#2c3866', 0.36),
} as const;

/** Metal that was brushed around its middle, as the wheels of a watch are. The bright fans on it stay where the light is while it turns. */
export function brushed(of: MeshStandardMaterial): MeshStandardMaterial {
  const one = of.clone();
  one.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFrom;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFrom = (modelViewMatrix * vec4(position.xy, 0., 0.)).xy;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFrom;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat turned = atan(vFrom.y, vFrom.x); float fan = pow(abs(cos(turned - .9)), 9.) + .7 * pow(abs(cos(turned + .45)), 16.); diffuseColor.rgb *= .38 + .62 * fan + .05 * sin(length(vFrom) * 110.);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * fan * .22;');
  };
  return one;
}

/** A night with a warm lamp to the left, the moon to the right, and snow below. It is never seen itself. */
export function mirrored(renderer: WebGLRenderer): Texture {
  const room = new Scene();
  const sky = new ShaderMaterial({
    side: BackSide, uniforms: { up: { value: new Color('#16245f') }, low: { value: new Color('#5d78c4') }, snow: { value: new Color('#26335f') } },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec3 d; uniform vec3 up, low, snow; void main() { float y = normalize(d).y; gl_FragColor = vec4(y > 0. ? mix(low, up, smoothstep(0., .5, y)) : mix(low * .5, snow, smoothstep(0., .4, -y)), 1.); }',
  });
  room.add(new Mesh(new SphereGeometry(30, 32, 20), sky));
  const light = (color: string, much: number, w: number, h: number, x: number, y: number, z: number) => {
    const one = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(much) }));
    one.position.set(x, y, z);
    one.lookAt(0, 0, 0);
    room.add(one);
  };
  light('#ffc27a', 9, 7, 5, -9, 4, 7);
  light('#ffcf94', 1.5, 13, 9, 0, 1.5, 15); // behind the eye, so that what looks at us is gold and not grey
  light('#fff1d6', 16, 1, 9, -3.4, 5, 10);
  light('#b9ccff', 7, 6, 6, 10, 8, 2);
  light('#ffe2b0', 11, 9, 0.7, 2, -2.6, 11);
  light('#8fa8ff', 4, 10, 3, 0, 9, -9);
  // dark bars give the bright edges something to stand against
  for (const x of [-6, 5.5]) { const bar = new Mesh(new BoxGeometry(1.6, 16, 0.4), new MeshBasicMaterial({ color: '#070b22' })); bar.position.set(x, 0, 9.6); room.add(bar); }
  const maker = new PMREMGenerator(renderer);
  const { texture } = maker.fromScene(room, 0.02, 0.1, 60);
  maker.dispose();
  return texture;
}
