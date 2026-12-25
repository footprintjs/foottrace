/** The sky and the light at each step: dusk over the app, and then the night of the program. */
import { ease, win } from '../film/math.ts';
import { world, type World } from '../home-film/worlds.ts';
import type { Moment } from './plan.ts';

const NIGHT = world('#060d33', '#17337f', '#8fb4ff', '#3a5fc4', 1);
const WIND = world('#231a45', '#5d4d8c', '#b7a6dc', '#7565ab', 0, 0.028);
const DUSK = world('#2a1552', '#b0506f', '#ffa07e', '#7b4bb0', 0.25);
const DAWN = world('#2c2a72', '#f2a07a', '#ffb98a', '#7d74c8', 0.1);

type Rgb = World['top'];
const between = (a: number, b: number, u: number) => a + (b - a) * u;
const colour = (a: Rgb, b: Rgb, u: number) => a.map((from, i) => between(from, b[i]!, u)) as unknown as Rgb;
const mix = (a: World, b: World, u: number): World => (u <= 0 ? a : { top: colour(a.top, b.top, u), low: colour(a.low, b.low, u), sun: colour(a.sun, b.sun, u), air: colour(a.air, b.air, u), stars: between(a.stars, b.stars, u), haze: between(a.haze, b.haze, u) });
export const worldOf = ({ when, wind, dawn }: Moment): World => mix(mix(mix(DUSK, NIGHT, ease.inOut(win(3.95, 4.5, when))), WIND, wind), DAWN, dawn);
