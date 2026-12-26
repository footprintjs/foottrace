/** The film in 3D: the clock in the snow, and the time inside of it. Every part is worked out from one moment, so it runs in both directions. */
import { MathUtils, Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, Scene, Vector2, Vector3, WebGLRenderer, type Object3D } from 'three';
import { ease, win } from '../../film/math.ts';
import { GATE, dawn, evening, frost, mist, turned } from '../plan.ts';
import { T, VISITS } from '../script.ts';
import type { Told } from '../steps.ts';
import { worldOf } from '../worlds.ts';
import { clock as theClock, type Act } from './clock.ts';
import { eye, type Rooms } from './eye.ts';
import { inside, type Act as Flies } from './inside.ts';
import { outside, within } from './light.ts';
import { mirrored } from './metal.ts';
import { flakes, skyOf } from './sky.ts';
import { yard } from './yard.ts';

export interface Picture {
  resize(width: number, height: number, density: number, rooms: Rooms): void;
  /** `clock` goes on for what moves by itself, and `lean` is where the mouse is, from -1 to 1. */
  draw(t: number, clock: number, lean: readonly [number, number]): void;
  /** Gets everything ready that is not in the first picture, a little at a time, so that the film does not stop for it later. */
  prepare(): Promise<void>;
}
/** All that is in the snow, and all that is inside of the clock. It needs no screen, so a test can play it. */
export function parts(out: Object3D, deep: Object3D, told: Told, fine: { readonly fine: boolean }): { readonly out: Act; readonly deep: Flies } {
  const acts = [theClock(out, told, fine).act, yard(out, told)];
  return { out: (t, clock) => { for (const act of acts) act(t, clock); }, deep: inside(deep, told, fine) };
}

/** How far the snow has fallen. It stands still in the frost, and it falls up when the time goes back. */
const fallen = (t: number, clock: number) => clock * 0.55 * (1 - frost(t)) - ease.inOut(win(T.turns, T.open + 0.2, t)) * 26;

export function open(canvas: HTMLCanvasElement, told: Told, narrow: boolean): Picture {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.autoClear = false;
  const fine = { fine: !narrow };
  const [out, deep] = [new Scene(), new Scene()];
  const [light, glow] = [outside(out, fine), within(deep)];
  const sky = skyOf(out);
  const snow = flakes(out, narrow ? 1000 : 1700, [44, 34, 34], new Vector3(1, 0, 6));
  const play = parts(out, deep, told, fine);
  // only what is smooth mirrors the room around it. If the whole scene had it, the snow would be as bright as by day
  const room = mirrored(renderer);
  for (const scene of [out, deep]) scene.traverse((one) => { if (one instanceof Mesh && one.material instanceof MeshStandardMaterial) one.material.envMap = room; });
  const { camera, resize, look } = eye();
  let [density, height] = [1, 1];
  let last: Parameters<Picture['draw']> = [0, 0, [0, 0]];
  const picture: Picture = {
    resize(width, high, dense, rooms) {
      renderer.setPixelRatio(dense);
      renderer.setSize(width, high, false);
      resize(width, high, rooms);
      height = high * dense;
      density = height / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)));
    },
    draw(...now) {
      const [t, clock, lean] = (last = now);
      const pace = look(t, clock, lean);
      const { z } = camera.position;
      renderer.clear();
      if (z < GATE || turned(t) > 0.0005) {
        glow(z - 9, evening(t), mist(t));
        play.deep(t, clock, { eye: camera, pace, px: 1 / density, density });
        renderer.render(deep, camera);
      }
      if (z < GATE) return;
      renderer.clearDepth();
      const world = worldOf(t);
      light(world, dawn(t));
      sky(world, clock);
      play.out(t, clock);
      snow(fallen(t, clock), density, 0.9 * (1 - win(0.6, -1, z)));
      renderer.render(out, camera);
    },
    async prepare() {
      await renderer.compileAsync(deep, camera);
      for (const moment of [1.2, 4.2, ...VISITS.map(({ at, goes }) => (at + goes) / 2), T.end]) {
        await new Promise((done) => setTimeout(done, 80));
        // drawn in a corner, and covered by the picture of now before anybody can see it
        const now = last;
        const { x, y } = renderer.getSize(new Vector2());
        renderer.setViewport(0, 0, 4, 4);
        picture.draw(moment, 0, [0, 0]);
        renderer.setViewport(0, 0, x, y);
        picture.draw(...now);
      }
    },
  };
  return picture;
}
