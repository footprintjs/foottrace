/** Where everything is at each moment. Numbers only, so it can be tested without 3D. */
import { clamp, during, ease, lerp, through, win } from '../film/math.ts';
import { EVENING, NIGHT, type Print } from '../home-film/plan.ts';
import { BEFORE_THE_NIGHT, FOUND, NOW, T, WHEN } from './script.ts';

/** The tracks of both records in one row, in the order in which they were made. */
export const PRINTS: readonly Print[] = [...EVENING, ...NIGHT];

/** One moment of the film. Everything that is drawn is worked out from it. */
export interface Moment {
  /** Where it is on the line of the ten steps. Between two numbers, the step is just being made, or being taken back. */
  readonly when: number;
  /** 1 = the camera is where the film wants it. 0 = it goes along with the time. */
  readonly told: number;
  /** How much of the tracks the wind has covered, 0..1. */
  readonly wind: number;
  /** The helper that finds out, 0..1. */
  readonly helper: number;
  /** 1 = Mia is there and asks. */
  readonly asks: number;
  /** 1 = she knows why. */
  readonly knows: number;
  /** The mark where the record ends, 0..1. */
  readonly edge: number;
  /** The morning after, 0..1. */
  readonly dawn: number;
}
/** What the film tells at the second `t`. */
export const at = (t: number): Moment => ({
  when: through(WHEN, t),
  told: 1 - ease.inOut(win(T.back - 0.3, T.back + 1.2, t)) + ease.inOut(win(T.rest, T.home, t)),
  wind: ease.inOut(win(T.wind, T.wind + 1.6, t)) - ease.inOut(win(T.title + 0.1, T.title + 1.6, t)),
  helper: win(T.wind + 0.2, T.wind + 0.4, t),
  asks: win(T.asks - 0.3, T.asks + 0.2, t),
  knows: win(T.home + 0.2, T.home + 0.6, t),
  edge: during(t, T.ends, T.rest, 0.5),
  dawn: ease.inOut(win(T.rest + 1.4, T.home + 0.6, t)),
});
/** The same moment in the hand of a visitor: the time is theirs, and what only the film does goes away. `much` is 0..1. */
export const held = (moment: Moment, when: number, much: number): Moment => ({
  ...moment,
  when,
  told: moment.told * (1 - much),
  wind: moment.wind * (1 - much),
  helper: Math.max(moment.helper, much),
  asks: Math.max(moment.asks, much),
  edge: Math.max(moment.edge, much),
  dawn: moment.dawn * (1 - much),
});

/** How deep a track is, 0..1. It is there from its step on. Pull the time back, and it goes. */
export const depth = (step: number, { when, wind }: Moment) => (step === 0 ? 1 : ease.out(win(step - 0.5, step - 0.05, when))) * (1 - (step > 4 ? wind : 0));
/** How much this is the step where the time stands, 0..1. */
export const here = (step: number, when: number) => 1 - ease.inOut(win(0.18, 0.5, Math.abs(when - step)));
/** How much light is in a track: the one where the time stands, and those that the film has found on the way back. */
export function light(step: number, moment: Moment, t: number) {
  const found = FOUND.find(([one]) => one === step);
  return depth(step, moment) * Math.max(here(step, moment.when), found ? 0.8 * ease.inOut(win(found[1], found[1] + 0.7, t)) : 0);
}
/** The parcel comes down on the sled in the last step. 0 = not there yet. */
export const loaded = (when: number) => ease.inOut(win(NOW - 0.75, NOW - 0.05, when));

type Spot = readonly [when: number, x: number, y: number, z: number];
/** The helper floats beside the track where the time stands. */
const BESIDE: readonly Spot[] = [
  ...EVENING.map(({ x, z }, i): Spot => [i, x + 2.25, 1.55, z + 0.9]), [BEFORE_THE_NIGHT, -5, 3.4, -2.6],
  ...NIGHT.slice(0, 4).map(({ x, z }, i): Spot => [i + 5, x + 2.25, 1.55, z + 0.9]), [NOW, 17.7, 1.5, 2.3],
];
/** Without a record it can only guess. */
const LOST: readonly Spot[] = [[T.wind + 0.2, 27, 9, -9], [T.guess, 14.6, 2.9, -0.6], [T.guess + 1.6, 13.2, 2.9, 0.4], [T.guess + 3.2, 16.2, 2.9, 0.2], [T.title + 0.8, 17.7, 1.5, 2.3], [T.rest, 17.7, 1.5, 2.3], [T.home, 16.9, 1.8, 3]];
export function helperAt({ when, told }: Moment, t: number) {
  const [x, y, z] = [1, 2, 3].map((which) => lerp(through(BESIDE, when, which), through(LOST, t, which), told)) as [number, number, number];
  return { x, y, z, lost: during(t, T.guess, T.title, 0.5) * told, looks: (1 - told) * clamp(1 - Math.abs(when - Math.round(when)) * 4) };
}
/** Where the light in the sky stands, in degrees: 0 is straight behind the snow, and less is to the left. It goes on with the time, and so do the shadows. */
const SHINES = [[0, -68], [4, -56], [5, -38], [NOW, 24]] as const;
export const lightAt = (when: number) => through(SHINES, when);
