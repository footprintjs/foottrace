/** Where everything stands in the street of the detective, and how its two pictures look at it. x goes to the right, z towards us. */
import { PerspectiveCamera, Vector3 } from 'three';
import { high, type Print } from '../snow/plan.ts';

/** One print for each step of the night, from far away to near us. */
const WAY = [[2.3, -9.4], [-2.4, -5.6], [2.9, -2.1], [-1.5, 1.5], [2.7, 4.4]] as const;
export const PRINTS: readonly Print[] = WAY.map(([x, z], i) => {
  const [from, to] = [WAY[Math.max(0, i - 1)]!, WAY[Math.min(WAY.length - 1, i + 1)]!];
  return { x, z, turn: Math.atan2(from[1] - to[1], to[0] - from[0]), left: i % 2 === 1, at: 0 };
});
export const FIGURE = { x: -4.5, z: 4.4, turn: 1.15 } as const;
/** The lamp in the street, and the place that it shines on. */
export const LANTERN = { x: -5.6, z: -1.6, on: [0.2, 0.6] } as const;
/** The tower of the clock stands at the end of the street: where the middle of its foot is, and how large it is beside the one in the film. Between the houses the street is twice as wide as `street`. */
export const [TOWER, STREET] = [{ x: 3.4, z: -44, size: 0.82 }, 8.6] as const;

export interface View {
  readonly size: readonly [wide: number, high: number];
  /** Where the eye is (x, height, z), the height that it looks at in the middle of the street, and how much of it all it sees, in degrees from below to above. */
  readonly eye: readonly [x: number, up: number, z: number, at: number, sees: number];
}
/** One picture for a phone, and one for a wide window. */
export const VIEWS = {
  tall: { size: [1080, 1350], eye: [0.1, 9.4, 18.6, 5.6, 58] },
  wide: { size: [1500, 1000], eye: [0.1, 8.8, 18.6, 4.5, 53] },
} as const satisfies Record<string, View>;
export function cameraOf({ size: [wide, tall], eye: [x, up, z, at, sees] }: View): PerspectiveCamera {
  const camera = new PerspectiveCamera(sees, wide / tall, 0.5, 420);
  camera.position.set(x, up, z);
  camera.lookAt(x * 0.5, at, -6);
  camera.updateMatrixWorld();
  return camera;
}
export type Spot = readonly [x: number, y: number];
/** Where each print is in a picture, in parts of its width and of its height. */
export function spotsOf(view: View): Spot[] {
  const camera = cameraOf(view);
  return PRINTS.map(({ x, z }) => { const { x: right, y: up } = new Vector3(x, high(x, z), z).project(camera); return [+(0.5 + right / 2).toFixed(4), +(0.5 - up / 2).toFixed(4)]; });
}
