/** The light in the snow and the light inside of the clock. */
import { DirectionalLight, FogExp2, HemisphereLight, PointLight, type Scene } from 'three';
import { lerp } from '../../film/math.ts';
import { world, type World } from '../../home-film/worlds.ts';
import { AXIS } from '../plan.ts';
import { MOON } from './sky.ts';

/** The moon behind the clock, and warm light from the front, so that its face can be seen. Returns what sets it to a world. */
export function outside(scene: Scene, { fine }: { readonly fine: boolean }): (world: World, day: number) => void {
  const haze = new FogExp2('#000000', 0.01);
  scene.fog = haze;
  const moon = new DirectionalLight('#ffffff', 2.7);
  moon.castShadow = true;
  moon.shadow.mapSize.setScalar(fine ? 3072 : 2048);
  moon.shadow.radius = 2.2;
  moon.shadow.normalBias = 0.05;
  Object.assign(moon.shadow.camera, { left: -17, right: 17, top: 15, bottom: -13, near: 1, far: 80 });
  moon.position.copy(MOON).multiplyScalar(40);
  moon.position.y = 21;
  moon.target.position.set(1.5, 2, 3);
  const front = new DirectionalLight('#ffd2a0', 0.7);
  front.position.set(-8, 5.5, 22); // low, so that it lights the clock and leaves the snow to the moon
  front.target.position.set(0, 4, 0);
  const air = new HemisphereLight('#ffffff', '#16245c', 0.85);
  scene.add(moon, moon.target, front, front.target, air);
  return ({ low, sun, air: around, haze: thick }, day) => {
    moon.color.setRGB(...sun, 'srgb');
    [moon.intensity, front.intensity, air.intensity] = [lerp(2.7, 3.4, day), lerp(0.7, 2.2, day), lerp(0.85, 2.1, day)];
    air.color.setRGB(...around, 'srgb');
    haze.color.setRGB(...low, 'srgb');
    haze.density = thick;
  };
}

const [NIGHT, DUSK] = [world('#070f3a', '#101d5e', '#b9ccff', '#6f8ff0', 0), world('#2a0f33', '#5a2450', '#ffc09a', '#e08aa4', 0)];
/** Lamps that go along with the eye. `at` is the place that it looks at. */
export function within(scene: Scene): (at: number, eve: number, mist: number) => void {
  const haze = new FogExp2('#000000', 0.02);
  scene.fog = haze;
  const [key, back, air, warm] = [new DirectionalLight('#ffffff', 2), new DirectionalLight('#ffffff', 1.5), new HemisphereLight('#ffffff', '#1a2660', 1.3), new PointLight('#ffb866', 26, 12, 1.7)];
  scene.add(key, key.target, back, back.target, air, warm);
  const mixed = (a: World['top'], b: World['top'], u: number) => a.map((from, i) => lerp(from, b[i]!, u)) as [number, number, number];
  return (at, eve, thick) => {
    key.position.set(-4, AXIS + 6, at + 8);
    key.target.position.set(0, AXIS - 0.5, at);
    back.position.set(5, AXIS + 5, at - 7);
    back.target.position.set(0, AXIS, at);
    warm.position.set(2.1, AXIS + 1.7, at + 2.6);
    key.color.setRGB(...mixed([1, 0.95, 0.86], [1, 0.9, 0.8], eve), 'srgb');
    back.color.setRGB(...mixed(NIGHT.sun, DUSK.sun, eve), 'srgb');
    air.color.setRGB(...mixed(NIGHT.air, DUSK.air, eve), 'srgb');
    air.groundColor.setRGB(...mixed([0.12, 0.18, 0.46], [0.36, 0.14, 0.32], eve), 'srgb');
    haze.color.setRGB(...mixed(mixed(NIGHT.low, DUSK.low, eve), [0.36, 0.37, 0.58], thick * 0.8), 'srgb');
    haze.density = lerp(0.021, 0.034, thick);
  };
}
