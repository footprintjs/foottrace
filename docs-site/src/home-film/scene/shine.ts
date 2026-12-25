/** The one light in the sky, and what comes from around. The film and the pictures of the other pages have the same. */
import { DirectionalLight, FogExp2, HemisphereLight, type Scene } from 'three';
import type { World } from '../worlds.ts';

/** Where the light stands if nobody says it: to the left, behind the snow. */
const STANDS = Math.atan2(-24, 17);
/** Returns what sets the light for a world, around the place `x` of the way. `stands`: how far around it is, 0 is straight behind the snow. */
export function shine(scene: Scene): (x: number, world: World, stands?: number) => void {
  const haze = new FogExp2('#000000', 0.01);
  scene.fog = haze;
  const sun = new DirectionalLight('#ffffff', 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.radius = 2.4;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 15, bottom: -15, near: 1, far: 90 });
  const front = new DirectionalLight('#fff1dd', 0.45); // so that faces and boards are not in their own shadow
  const air = new HemisphereLight('#ffffff', '#2a3f86', 1.25);
  scene.add(sun, sun.target, front, front.target, air);
  return (x, { low, sun: shines, air: around, haze: thick }, stands = STANDS) => {
    // low and from behind: long shadows, and every track has a bright wall
    sun.position.set(x + Math.sin(stands) * Math.hypot(24, 17), 15, -Math.cos(stands) * Math.hypot(24, 17));
    sun.target.position.set(x, 0, 0);
    front.position.set(x + 6, 4, 26); // low, so that it does not make the snow flat
    front.target.position.set(x, 1, 0);
    sun.color.setRGB(...shines, 'srgb');
    air.color.setRGB(...around, 'srgb');
    haze.color.setRGB(...low, 'srgb');
    haze.density = thick;
  };
}
