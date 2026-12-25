/** Where the eye is. It goes along with the time, unless the film wants to show something else. */
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { clamp, lerp, through, win } from '../../film/math.ts';
import type { Moment } from '../plan.ts';
import { T } from '../script.ts';

/** When, the place it looks at (x, height, z), how far away it is, how high above the ground (in degrees), and how far around to the right. */
type Key = readonly [when: number, x: number, up: number, z: number, far: number, high: number, around: number];
interface Eyes {
  /** At each of the ten steps. */
  readonly along: readonly Key[];
  /** At each second of the film, while it tells. */
  readonly told: readonly Key[];
}
const WIDE: Eyes = {
  along: [
    [0, -19.4, 0.4, -4.8, 26.5, 34, 0], [2, -18.4, 0.4, -4.8, 26.5, 34, 0], [3, -17.8, 0.4, -4.8, 26.5, 34, 0], [4, -17.4, 0.4, -4.8, 26.5, 34, 0],
    [5, 0.4, 0, -1.6, 20.5, 38, 0], [6, 3.4, 0, -1.6, 20.5, 38, 0], [7, 6.4, 0, -1.6, 20.5, 38, 0], [8, 9.6, 0, -1.6, 20.5, 38, 0], [9, 18.8, 2.5, -1.6, 23, 25, 0],
  ],
  told: [
    [0, 8.2, 0, -7.2, 35.8, 36, 0], [T.asks - 0.6, 8.6, 0, -7.2, 35.2, 36, 0],
    [T.asks + 1.4, 17.6, 1.9, -1.6, 20.5, 22, 0], [T.wind, 17.8, 1.9, -1.6, 20, 22, 0],
    [T.wind + 2, 13, 0.8, -3, 24, 30, 0], [T.title, 12.8, 0.8, -3, 24, 30, 0], [T.title + 2.2, 9.4, 0, -4.8, 30, 37, 0], [T.back + 1.2, 9.4, 0, -4.8, 30, 37, 0],
    [T.back + 1.3, 12, 4.6, -3, 34, 9, 20], [T.end, 12, 4.6, -3, 34.6, 9, 19],
  ],
};
/** A window that is less wide than high sees a part of the way. */
const PHONE: Eyes = {
  along: [
    [0, -20.6, 0.6, -4.9, 35, 36, 0], [2, -17.6, 0.6, -5.2, 35, 36, 0], [4, -14, 0.6, -5.2, 35, 36, 0],
    [5, 1.2, 0.6, -0.4, 27, 36, 0], [6, 4.8, 0.6, -0.4, 27, 36, 0], [7, 8.6, 0.6, -0.4, 27, 36, 0], [8, 12.6, 0.6, -0.4, 27, 36, 0], [9, 19, 1.2, -0.4, 28, 32, 0],
  ],
  told: [
    [0, 13.4, 0, -1.4, 34, 36, 0], [T.asks - 0.6, 13.6, 0, -1.4, 34, 36, 0],
    [T.asks + 1.2, 21.2, 1.9, -0.6, 25, 22, 0], [T.wind, 21.2, 1.9, -0.6, 24.6, 22, 0], [T.wind + 1.8, 15.6, 1.2, -0.6, 28, 30, 0], [T.title, 15.4, 1.2, -0.6, 28, 30, 0],
    [T.title + 2.2, 8.4, 0, -2, 44, 38, 0], [T.back + 1.2, 8.4, 0, -2, 44, 38, 0],
    [T.back + 1.3, 18.8, 2.6, -0.6, 33, 11, 34], [T.end, 18.8, 2.6, -0.6, 33.6, 11, 33],
  ],
};

/** Where the words end that stand above the picture, and how high what stands under it is. There is none of it when they stand beside the picture. */
export interface Room { readonly words: number; readonly below: number }
export interface Eye {
  readonly camera: PerspectiveCamera;
  /** Says how much room there is, in pixels: when the film tells, and when it goes along with the time. */
  resize(width: number, height: number, room: { readonly told: Room; readonly along: Room } | undefined): void;
  /** Goes to where it is at a moment, and returns what is seen there. */
  look(moment: Moment, t: number, clock: number): Vector3;
}
export function eye(): Eye {
  const camera = new PerspectiveCamera(30, 1, 0.5, 420);
  let [wide, tall, onTop, down, goes] = [1, 1, false, 0, 0];
  const [shown, to] = [new Vector3(), new Vector3()];
  return {
    camera,
    resize(width, height, room) {
      [wide, tall, onTop] = [width, height, !!room];
      const aspect = width / height;
      // the way is wide, so a window that is less wide sees more of the height
      camera.fov = onTop ? lerp(46, 35, win(0.55, 0.95, aspect)) : MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(15)) * Math.max(1, 1.7 / aspect)));
      // its middle goes to the middle of what the words and the slider leave free
      [down, goes] = room ? [room.told, room.along].map(({ words, below }) => clamp((words - below) / 2, -height * 0.1, height * 0.24)) as [number, number] : [0, 0];
    },
    look({ when, told }, t, clock) {
      const { along, told: film } = onTop ? PHONE : WIDE;
      const [x, up, z, far, rises, around] = [1, 2, 3, 4, 5, 6].map((which) => lerp(through(along, when, which), through(film, t, which), told)) as [number, number, number, number, number, number];
      const aside = 5.2 * win(1.72, 2.25, wide / tall); // a very wide window has room to keep the picture clear of the words
      const [e, a] = [MathUtils.degToRad(rises + Math.sin(clock * 0.23) * 0.3), MathUtils.degToRad(around + Math.sin(clock * 0.17) * 0.4)];
      to.set(x - aside, up, z);
      camera.position.set(to.x + Math.sin(a) * Math.cos(e) * far, up + Math.sin(e) * far, z + Math.cos(a) * Math.cos(e) * far);
      camera.lookAt(to);
      camera.setViewOffset(wide, tall, 0, -lerp(goes, down, told), wide, tall);
      return shown.set(x, up, z);
    },
  };
}
