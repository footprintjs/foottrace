/** Where the eye is at each moment, and how it keeps the picture clear of the words. */
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { clamp, ease, lerp, win } from '../../film/math.ts';
import { AXIS, CLOCK, DEEP } from '../plan.ts';
import { T, VISITS } from '../script.ts';

const { y: Y } = CLOCK;
/** When, the place it looks at, how much around it has to be seen (across and up), how high above that place and how far around to the right it is, in degrees. */
export type Shot = readonly [when: number, x: number, y: number, z: number, wide: number, tall: number, high: number, around: number];
/**
 * From frame to frame. It goes around each moment while the time stands still, and it is in the middle when it flies through a frame.
 * `far` is about how far away it stands, and `low` how far below the middle it looks, so that the name of the step is in the picture too.
 */
const visits = (least: number, tall: number, far: number, turns: number, low: number): readonly Shot[] => VISITS.flatMap(({ step, at, goes }, i): Shot[] => {
  const [z, next, side] = [DEEP[step]!, VISITS[i + 1], i % 2 ? 1 : -1];
  const wide = step === 4 ? Math.max(least, 5.35) : least; // the agent stands beside the app
  const there: Shot[] = [[at, 0, AXIS - low, z, wide, tall, 3, side * turns], [goes, 0, AXIS - low, z, wide * 0.95, tall * 0.95, 6, side * -turns * 0.6]];
  return next ? [...there, [lerp(goes, next.at, clamp(far / (z - DEEP[next.step]!), 0.3, 0.7)), 0, AXIS, lerp(z, DEEP[next.step]!, clamp(far / (z - DEEP[next.step]!), 0.3, 0.7)), wide, tall, 0.4, 0]] : [...there, [goes + 0.07, 0, AXIS, z + 7, wide, tall, 0.4, 0]];
});
export const WIDE: readonly Shot[] = [
  [0, 0, Y + 0.5, 0, 10.6, 10.4, -9, -24], [0.42, 0, Y + 0.3, 0, 10.2, 10, -8, -17],
  [0.92, 5.2, 1.75, 5.4, 6.8, 4.7, 5, 13], [1.5, 5.2, 1.75, 5.4, 6.4, 4.4, 5, 5],
  [1.96, 0, Y - 0.6, 0, 12.4, 12.4, 2, 10], [2.52, 0, Y - 0.4, 0, 11.4, 11.4, 2, -2],
  [2.86, 0, Y, 0, 9.4, 8.9, 1, -13], [3.5, 0, Y, 0, 9, 8.5, 1, 3],
  [3.78, 0, Y, 0, 9.6, 9.1, 1, 9], [4.3, 0, Y - 0.3, 0, 8.6, 8.1, 1, 2], [4.56, 0, AXIS + 0.5, -0.6, 7, 6.8, 0.5, 0], [4.8, 0, AXIS, -9.4, 6.6, 6.6, 0.4, 0],
  ...visits(5.5, 5.4, 9, 15, 0.28),
  [T.home, 0, AXIS + 0.5, 0, 8.4, 8, 0.6, 0], [13.72, 1.7, 13, 1.2, 19, 30, -2, 10], [T.end, 1.9, 12.6, 1.4, 18.6, 29.4, -2, 14],
];
export const NARROW: readonly Shot[] = [
  [0, 0.1, Y + 0.6, 0, 9.4, 11, -9, -21], [0.42, 0.1, Y + 0.4, 0, 9, 10.6, -8, -14],
  [0.92, 4.75, 1.8, 5.6, 5.9, 4.8, 5, 12], [1.5, 4.75, 1.8, 5.6, 5.7, 4.6, 5, 5],
  [1.96, 0, Y - 0.6, 0, 10.4, 12.4, 2, 9], [2.52, 0, Y - 0.4, 0, 10, 11.8, 2, -2],
  [2.86, 0, Y + 0.6, 0, 8.9, 9, 1, -10], [3.5, 0, Y + 0.6, 0, 8.7, 8.7, 1, 3], // a little lower, so that the point of its roof is below the words
  [3.78, 0, Y + 0.4, 0, 9, 9, 1, 8], [4.3, 0, Y - 0.3, 0, 8.4, 8.2, 1, 2], [4.56, 0, AXIS + 0.5, -0.6, 6.4, 6.9, 0.5, 0], [4.8, 0, AXIS, -9.4, 5.2, 6.4, 0.4, 0],
  ...visits(4.75, 5.4, 10.5, 12, 0.2),
  [T.home, 0, AXIS + 0.5, 0, 7.6, 8, 0.6, 0], [13.72, 1.2, 11.4, 1.2, 13.2, 25, -2, 8], [T.end, 1.4, 11.2, 1.4, 13, 24.6, -2, 12],
];

/** One value of a list of shots. It goes through all of them without a stop, never further than the next one, and rests where two are the same. */
export function glide(keys: readonly (readonly number[])[], at: number, which: number): number {
  const n = keys.findIndex(([when]) => when! > at);
  if (n === 0) return keys[0]![which]!;
  if (n < 0) return keys.at(-1)![which]!;
  const step = (i: number) => (i < 0 || i >= keys.length - 1 ? 0 : (keys[i + 1]![which]! - keys[i]![which]!) / (keys[i + 1]![0]! - keys[i]![0]!));
  const pace = (i: number) => { const [a, b] = [step(i - 1), step(i)]; return a * b <= 0 ? 0 : (2 * a * b) / (a + b); };
  const [a, b] = [keys[n - 1]!, keys[n]!];
  const long = b[0]! - a[0]!;
  const u = (at - a[0]!) / long;
  const [u2, u3] = [u * u, u * u * u];
  return (2 * u3 - 3 * u2 + 1) * a[which]! + (u3 - 2 * u2 + u) * long * pace(n - 1) + (3 * u2 - 2 * u3) * b[which]! + (u3 - u2) * long * pace(n);
}

/** The part of the window that the words leave free, in pixels. */
export interface Room { readonly x: number; readonly y: number; readonly wide: number; readonly tall: number }
/** At the beginning, while the story goes on, and at the end. */
export type Rooms = readonly [first: Room, later: Room, last: Room];
export interface Eye {
  readonly camera: PerspectiveCamera;
  resize(width: number, height: number, rooms: Rooms): void;
  /** Goes to its place. Returns how fast it flies there, 0..1. `lean` is where the mouse is, from -1 to 1. */
  look(t: number, clock: number, lean: readonly [number, number]): number;
}
export function eye(): Eye {
  const camera = new PerspectiveCamera(40, 1, 0.12, 480);
  const at = new Vector3();
  let [width, height] = [1, 1];
  const any: Room = { x: 0, y: 0, wide: 1, tall: 1 };
  let rooms: Rooms = [any, any, any];
  return {
    camera,
    resize(w, h, all) {
      [width, height, rooms] = [w, h, all];
      [camera.aspect, camera.fov] = [w / h, w > h ? 40 : 52];
    },
    look(t, clock, [right, up]) {
      const keys = width > height ? WIDE : NARROW;
      const value = (which: number) => glide(keys, t, which);
      const [goes, ends] = [ease.inOut(win(0.4, 0.85, t)), ease.inOut(win(T.home, 13.72, t))];
      const room = (name: keyof Room) => lerp(lerp(rooms[0][name], rooms[1][name], goes), rooms[2][name], ends);
      const half = Math.tan(MathUtils.degToRad(camera.fov / 2));
      const far = Math.max((value(5) / 2 / half) * (height / room('tall')), (value(4) / 2 / half) * (height / room('wide')));
      const high = MathUtils.degToRad(clamp(value(6) + Math.sin(clock * 0.31) * 0.4 - up * 1.2, -30, 80));
      const around = MathUtils.degToRad(value(7) + Math.sin(clock * 0.23) * 0.6 + right * 2.4);
      at.set(value(1), value(2), value(3));
      camera.position.set(at.x + Math.sin(around) * Math.cos(high) * far, Math.max(0.6, at.y + Math.sin(high) * far), at.z + Math.cos(around) * Math.cos(high) * far);
      camera.lookAt(at);
      camera.setViewOffset(width, height, width / 2 - (room('x') + room('wide') / 2), height / 2 - (room('y') + room('tall') / 2), width, height);
      return clamp(Math.abs(glide(keys, t + 0.01, 3) - glide(keys, t - 0.01, 3)) / 0.02 / 130);
    },
  };
}
