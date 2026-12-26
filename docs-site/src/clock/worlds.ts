/** The sky and the light at each moment, outside in the snow. One quiet colour at a time. */
import { ease, win } from '../film/math.ts';
import { world, type World } from '../snow/worlds.ts';
import { dawn, evening, frost, mist } from './plan.ts';
import { T } from './script.ts';

const NIGHT = world('#0a1226', '#44506e', '#e9eeff', '#8a97bd', 1, 0.0085);
const ICE = world('#2a3446', '#8b97a8', '#e4ebf4', '#a3b0c2', 0.12, 0.018);
const DEEP = world('#070c1a', '#2a3350', '#dfe6ff', '#6c7694', 1, 0.0085);
const DAWN = world('#5a7296', '#f2d3ab', '#fff0d2', '#c3cbda', 0.06, 0.0075);
/** By day the words are light too, so what is behind them is darker than the sky. */
const SHADE = world('#2b3d5e', '#f2d3ab', '#fff0d2', '#c3cbda', 0.06, 0.0075);

type Rgb = World['top'];
const between = (a: number, b: number, u: number) => a + (b - a) * u;
const colour = (a: Rgb, b: Rgb, u: number) => a.map((from, i) => between(from, b[i]!, u)) as unknown as Rgb;
const mix = (a: World, b: World, u: number): World => (u <= 0 ? a : { top: colour(a.top, b.top, u), low: colour(a.low, b.low, u), sun: colour(a.sun, b.sun, u), air: colour(a.air, b.air, u), stars: between(a.stars, b.stars, u), haze: between(a.haze, b.haze, u) });
export const worldOf = (t: number, day = DAWN): World => mix(mix(mix(NIGHT, ICE, frost(t)), DEEP, ease.inOut(win(T.turns - 0.1, T.open, t))), day, dawn(t));

const [INSIDE, EVENING, MIST] = [world('#140a05', '#140a05', '#ffffff', '#ffffff', 0), world('#1a0806', '#1a0806', '#ffffff', '#ffffff', 0), world('#33281f', '#33281f', '#ffffff', '#ffffff', 0)];
/** The colour behind the words: that of the sky over the clock, or of the time inside. Light words can be read on all of it. */
export const behind = (t: number): Rgb => {
  const within = ease.inOut(win(T.dives, T.dives + 0.3, t)) * (1 - ease.inOut(win(T.home - 0.2, T.home, t)));
  return mix(worldOf(t, SHADE), mix(mix(INSIDE, EVENING, evening(t)), MIST, mist(t)), within).top;
};
