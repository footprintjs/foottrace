/** The film of the home page in 3D. Every part is worked out from one moment, so its time can run in both directions. */
import { Scene, type Object3D } from 'three';
import { MathUtils } from 'three';
import { snowy } from '../../home-film/scene/scene.ts';
import { shine } from '../../home-film/scene/shine.ts';
import { skyOf } from '../../home-film/scene/sky.ts';
import type { Tale } from '../moments.ts';
import { lightAt, type Moment } from '../plan.ts';
import { worldOf } from '../worlds.ts';
import { eye, type Eye } from './eye.ts';
import { app, edge, helper, mia, signs, sled, tracks, type Act } from './things.ts';

export interface Picture {
  /** See `Eye` in eye.ts. */
  resize(width: number, height: number, density: number, room: Parameters<Eye['resize']>[2]): void;
  draw(moment: Moment, t: number, clock: number): void;
}
/** All that is in the snow. It needs no screen, so a test can play it. */
export function parts(to: Object3D, tale: Tale): Act {
  const acts: readonly Act[] = [tracks(to), signs(to, tale), sled(to), app(to, tale), mia(to), helper(to), edge(to, tale)];
  return (moment, t, clock) => {
    for (const act of acts) act(moment, t, clock);
  };
}
export function open(canvas: HTMLCanvasElement, tale: Tale): Picture {
  const renderer = snowy(canvas);
  const scene = new Scene();
  const lit = shine(scene);
  const { camera, resize, look } = eye();
  const [sky, play] = [skyOf(scene), parts(scene, tale)];
  return {
    resize(width, height, density, room) {
      renderer.setPixelRatio(density);
      renderer.setSize(width, height, false);
      resize(width, height, room);
    },
    draw(moment, t, clock) {
      const world = worldOf(moment);
      lit(look(moment, t, clock).x, world, MathUtils.degToRad(lightAt(moment.when)));
      sky(world, clock);
      play(moment, t, clock);
      renderer.render(scene, camera);
    },
  };
}
