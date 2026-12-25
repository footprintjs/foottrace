/** The sky and the light at each moment, outside in the snow. One quiet colour at a time. */
import { ease, win } from '../film/math.ts';
import { world, type World } from '../home-film/worlds.ts';
import { dawn, evening, frost, mist } from './plan.ts';
import { T } from './script.ts';

const NIGHT = world('#050b2c', '#1a3a8c', '#9dbcff', '#3a5fc4', 1, 0.0085);
const ICE = world('#1a2145', '#54659c', '#b4c3ea', '#6f80b8', 0.12, 0.018);
const DEEP = world('#03071f', '#101f5c', '#7f9cf0', '#263f94', 1, 0.0085);
const DAWN = world('#27307c', '#f3a57c', '#ffc08f', '#8a84d0', 0.06, 0.0085);

type Rgb = World['top'];
const between = (a: number, b: number, u: number) => a + (b - a) * u;
const colour = (a: Rgb, b: Rgb, u: number) => a.map((from, i) => between(from, b[i]!, u)) as unknown as Rgb;
const mix = (a: World, b: World, u: number): World => (u <= 0 ? a : { top: colour(a.top, b.top, u), low: colour(a.low, b.low, u), sun: colour(a.sun, b.sun, u), air: colour(a.air, b.air, u), stars: between(a.stars, b.stars, u), haze: between(a.haze, b.haze, u) });
export const worldOf = (t: number): World => mix(mix(mix(NIGHT, ICE, frost(t)), DEEP, ease.inOut(win(T.turns - 0.1, T.open, t))), DAWN, dawn(t));

const [INSIDE, EVENING, MIST] = [world('#040824', '#040824', '#ffffff', '#ffffff', 0), world('#170818', '#170818', '#ffffff', '#ffffff', 0), world('#22264a', '#22264a', '#ffffff', '#ffffff', 0)];
/** The colour behind the words: that of the sky over the clock, and then that of the time inside. */
export const behind = (t: number): Rgb => {
  const within = ease.inOut(win(T.dives, T.dives + 0.3, t)) * (1 - ease.inOut(win(T.home - 0.2, T.home, t)));
  return mix(worldOf(t), mix(mix(INSIDE, EVENING, evening(t)), MIST, mist(t)), within).top;
};
