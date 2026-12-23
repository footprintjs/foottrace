/** The home page film in 3D: the parts that play in the snow. Their light is in shine.ts, and where they are seen from in eye.ts. */
import { NeutralToneMapping, PCFShadowMap, Scene, WebGLRenderer, type Object3D } from 'three';
import type { Film } from '../play.ts';
import type { Tale } from '../tale.ts';
import { worldAt } from '../worlds.ts';
import { eye } from './eye.ts';
import { helper } from './helper.ts';
import { mia } from './mia.ts';
import { shine } from './shine.ts';
import { sky } from './sky.ts';
import { snow } from './snow.ts';
import type { Act } from './stage.ts';
import { talk } from './talk.ts';
import { poles, screen, sled } from './things.ts';

/** All that plays in the snow. It needs no screen, so a test can play it. */
export function parts(to: Object3D, tale: Tale): Act {
  const acts: readonly Act[] = [sky(to), snow(to), poles(to, tale), sled(to), screen(to, tale), mia(to), helper(to), talk(to, tale)];
  return (t, clock) => {
    for (const act of acts) act(t, clock);
  };
}

export function snowy(canvas: HTMLCanvasElement): WebGLRenderer {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  return renderer;
}

export function tracks(canvas: HTMLCanvasElement, tale: Tale): Film {
  const renderer = snowy(canvas);
  const scene = new Scene();
  const lit = shine(scene);
  const { camera, resize, look } = eye();
  const play = parts(scene, tale);
  return {
    resize(width, height, density, words) {
      renderer.setPixelRatio(density);
      renderer.setSize(width, height, false);
      resize(width, height, words);
    },
    draw(t, clock) {
      lit(look(t, clock).x, worldAt(t));
      play(t, clock);
      renderer.render(scene, camera);
    },
  };
}
