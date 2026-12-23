/** Where the eye is at each moment, in every kind of window. It moves slowly, and never while there is something to read. */
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { clamp, lerp, through, win } from '../../film/math.ts';
import { T } from '../script.ts';

/** When, the place it looks at (x, height, z), how far away it is, how high above the ground (in degrees), and how far around to the right. */
type Key = readonly [when: number, x: number, up: number, z: number, far: number, high: number, around: number];
const EYE: readonly Key[] = [
  [0, 8.2, 0, -8.2, 35.8, 36, 0], [T.asks - 0.8, 9, 0, -8.2, 35.2, 36, 0],
  [T.asks + 1.4, 17.6, 1.9, -1.6, 20.5, 22, 0], [T.wind, 17.8, 1.9, -1.6, 20, 22, 0],
  [T.wind + 2, 13, 0.8, -3, 24, 30, 0], [T.title, 12.8, 0.8, -3, 24, 30, 0],
  [T.title + 2.2, 8.4, 0, -4.6, 28, 37, 0], [T.back - 0.2, 8.4, 0, -4.6, 28, 37, 0],
  [T.back + 1.6, 9.4, 0, -1.6, 20.5, 38, 0], [T.back + 3, 8.4, 0, -1.6, 20.5, 38, 0], [T.ends - 0.4, 1.6, 0, -1.6, 20.5, 38, 0],
  [T.ends + 1.8, -1.4, 0, -1.4, 18, 36, 0], [T.app - 0.2, -1.4, 0, -1.4, 18, 36, 0],
  [T.app + 2.6, -19.6, 0.4, -4.8, 26.5, 33, 0], [T.agent - 0.4, -19.6, 0.4, -4.8, 26.5, 33, 0],
  [T.agent + 1.4, -19, 0.2, -4.6, 26, 34, 0], [T.person - 0.8, -19.2, 0.2, -4.6, 26, 34, 0], [T.person + 1, -20.8, 0.2, -4.6, 26, 34, 0], [T.dawn - 0.4, -20.8, 0.2, -4.6, 26, 34, 0],
  [T.dawn + 3.4, 12, 4.6, -3, 34, 9, 20], [T.end, 12, 4.6, -3, 34.6, 9, 19],
];
/** A window that is less wide than high sees a part of the way, and goes along with what happens. */
const PHONE: readonly Key[] = [
  [0, 3, 0, -1, 29, 36, 0], [T.first + 0.4, 3, 0, -1, 29, 36, 0], [T.loaded, 15.6, 0, -1, 29, 36, 0], [T.asks - 0.6, 15.8, 0, -1, 29, 36, 0],
  [T.asks + 1.2, 21.2, 1.9, -0.6, 25, 22, 0], [T.wind, 21.2, 1.9, -0.6, 24.6, 22, 0], [T.wind + 1.8, 15.6, 1.2, -0.6, 28, 30, 0], [T.title, 15.4, 1.2, -0.6, 28, 30, 0],
  [T.title + 2.2, 8.4, 0, -2, 44, 38, 0], [T.back - 0.2, 8.4, 0, -2, 44, 38, 0],
  ...[12.6, 8.6, 4.8, 1.2].flatMap((x, i): Key[] => [[T.back + 1.2 + i * T.step, x, 0.6, -0.4, 27, 36, 0], [T.back + 2.3 + i * T.step, x, 0.6, -0.4, 27, 36, 0]]),
  [T.ends + 1.6, -2.6, 0.6, -0.4, 31, 34, 0], [T.app - 0.2, -2.6, 0.6, -0.4, 31, 34, 0],
  [T.app + 2.6, -17.4, 0.6, -2.6, 45, 34, 0], [T.agent - 0.4, -17.4, 0.6, -2.6, 45, 34, 0],
  [T.agent + 1.2, -12.8, 0.6, -3.6, 29, 36, 0], [T.person - 0.8, -12.8, 0.6, -3.6, 29, 36, 0], [T.person + 0.8, -20.2, 0.6, -2.2, 29, 36, 0], [T.dawn - 0.4, -20.2, 0.6, -2.2, 29, 36, 0],
  [T.dawn + 3.4, 18.8, 2.6, -0.6, 33, 11, 34], [T.end, 18.8, 2.6, -0.6, 33.6, 11, 33],
];

export interface Eye {
  readonly camera: PerspectiveCamera;
  /** `words`: see `Film` in ../play.ts. */
  resize(width: number, height: number, words: number): void;
  /** Goes to where it is at `t`, and returns what the film shows there. */
  look(t: number, clock: number): Vector3;
}
export function eye(): Eye {
  const camera = new PerspectiveCamera(30, 1, 0.5, 420);
  let [wide, tall, onTop, first, later] = [1, 1, false, 0, 0];
  const [shown, to] = [new Vector3(), new Vector3()];
  return {
    camera,
    resize(width, height, words) {
      [wide, tall, onTop] = [width, height, words > 0];
      const aspect = width / height;
      // the way is wide, so a window that is less wide sees more of the height
      camera.fov = onTop ? lerp(46, 35, win(0.55, 0.95, aspect)) : MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(15)) * Math.max(1, 1.7 / aspect)));
      // the first picture has the most words above it, so it can go down more than the others
      [first, later] = [0.25, 0.17].map((most) => (onTop ? clamp(words + 10 - height * 0.25, 0, height * most) : 0)) as [number, number];
    },
    look(t, clock) {
      const keys = onTop ? PHONE : EYE;
      const [x, up, z, far, rises, around] = [1, 2, 3, 4, 5, 6].map((which) => through(keys, t, which)) as [number, number, number, number, number, number];
      const aside = 5.2 * win(1.72, 2.25, wide / tall); // a very wide window has room to keep the picture clear of the words
      const [e, a] = [MathUtils.degToRad(rises + Math.sin(clock * 0.23) * 0.3), MathUtils.degToRad(around + Math.sin(clock * 0.17) * 0.4)];
      to.set(x - aside, up, z);
      camera.position.set(to.x + Math.sin(a) * Math.cos(e) * far, up + Math.sin(e) * far, z + Math.cos(a) * Math.cos(e) * far);
      camera.lookAt(to);
      camera.setViewOffset(wide, tall, 0, -lerp(first, later, win(T.asks, T.asks + 1.8, t)), wide, tall);
      return shown.set(x, up, z);
    },
  };
}
