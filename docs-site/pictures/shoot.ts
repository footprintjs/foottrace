/** Runs in a browser: draws every step of every picture, and gives them to `shoot.mjs`. */
import { PerspectiveCamera, Scene } from 'three';
import { MathUtils } from 'three';
import { shine } from '../src/home-film/scene/shine.ts';
import { snowy } from '../src/home-film/scene/scene.ts';
import { words } from '../src/shots/words.ts';
import { SHOTS } from './shots.ts';

const ONLY = new URL(location.href).searchParams.get('only')?.split(',');
const send = (path: string, body: BodyInit) => fetch(path, { method: 'POST', body });
async function all() {
  await Promise.all(['600 40px Inter', '700 40px Inter', '800 40px Inter', '600 40px "JetBrains Mono"'].map((font) => document.fonts.load(font)));
  const canvas = document.createElement('canvas');
  const renderer = snowy(canvas);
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
      await send(`/${name}/${step}.png`, await new Promise<Blob>((done) => canvas.toBlob((blob) => done(blob!))));
    }
  }
}
void all().then(() => send('/done', JSON.stringify(words())), (error: Error) => send('/failed', error.stack ?? String(error)));
