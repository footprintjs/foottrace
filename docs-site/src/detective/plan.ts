/** Where everything stands in the street of the detective, and how its two pictures look at it. x goes to the right, z towards us. */
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { high, type Print } from '../snow/plan.ts';

/** One print for each step of the night, from far away to near us. */
const WAY = [[1.7, -8.4], [-1.6, -5.2], [1.9, -2], [-1.2, 1.3], [1.9, 4.5]] as const;
export const PRINTS: readonly Print[] = WAY.map(([x, z], i) => {
  const [from, to] = [WAY[Math.max(0, i - 1)]!, WAY[Math.min(WAY.length - 1, i + 1)]!];
  return { x, z, turn: Math.atan2(from[1] - to[1], to[0] - from[0]), left: i % 2 === 1, at: 0 };
});
export const FIGURE = { x: -4.5, z: 4.4, turn: 1.15 } as const;
/** The lamp in the street, and the place that it shines on. */
export const LANTERN = { x: -5.6, z: -1.6, on: [0.2, 0.6] } as const;

export interface View {
  readonly size: readonly [wide: number, high: number];
  /** The place it looks at (x, height, z), how far away it is, and how high above the ground in degrees. */
  readonly eye: readonly [x: number, up: number, z: number, far: number, rises: number];
}
/** One picture for a phone, and one for a wide window. */
export const VIEWS = {
  tall: { size: [1080, 1350], eye: [-0.55, 0.5, -1.3, 30, 39] },
  wide: { size: [1500, 1000], eye: [-0.4, 0.6, -1.5, 24, 37] },
} as const satisfies Record<string, View>;
export function cameraOf({ size: [wide, tall], eye: [x, up, z, far, rises] }: View): PerspectiveCamera {
  const camera = new PerspectiveCamera(30, wide / tall, 0.5, 420);
  const e = MathUtils.degToRad(rises);
  camera.position.set(x, up + Math.sin(e) * far, z + Math.cos(e) * far);
  camera.lookAt(x, up, z);
  camera.updateMatrixWorld();
  return camera;
}
export type Spot = readonly [x: number, y: number];
/** Where each print is in a picture, in parts of its width and of its height. */
export function spotsOf(view: View): Spot[] {
  const camera = cameraOf(view);
  return PRINTS.map(({ x, z }) => { const { x: right, y: up } = new Vector3(x, high(x, z), z).project(camera); return [+(0.5 + right / 2).toFixed(4), +(0.5 - up / 2).toFixed(4)]; });
}
