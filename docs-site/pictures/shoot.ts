/** Runs in a browser: draws every step of every picture, and gives them to `shoot.mjs`. */
import { MathUtils, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { words } from '../src/shots/words.ts';
import { shine } from '../src/snow/scene/shine.ts';
import { NOIR, aged, developed } from './looks.ts';
import { picture, run } from './send.ts';
import { SHOTS } from './shots.ts';

const ONLY = new URL(location.href).searchParams.get('only')?.split(',');
run(async () => {
  const canvas = document.createElement('canvas');
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  for (const [name, { size: [wide, high], world, eye: [x, up, z, far, rises, around], steps, build }] of Object.entries(SHOTS)) {
    if (ONLY && !ONLY.includes(name)) continue;
    const scene = new Scene();
    const show = build(scene, words());
    shine(scene)(x, world);
    const camera = new PerspectiveCamera(30, wide / high, 0.5, 420);
    const [e, a] = [MathUtils.degToRad(rises), MathUtils.degToRad(around)];
    camera.position.set(x + Math.sin(a) * Math.cos(e) * far, up + Math.sin(e) * far, z + Math.cos(a) * Math.cos(e) * far);
    camera.lookAt(x, up, z);
    renderer.setPixelRatio(1);
    renderer.setSize(wide, high, false);
    for (let step = 0; step < steps; step++) {
      show(step);
      renderer.render(scene, camera);
      renderer.render(scene, camera); // the first time, a new shape may still miss its shadow
      await picture((world === NOIR ? developed : aged)(canvas), name, step);
    }
  }
  return words();
});
