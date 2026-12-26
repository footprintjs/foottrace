/** Where everything is at each moment. Numbers only, so it can be tested without 3D. x goes to the right, z towards us. */
import { clamp, during, ease, lerp, win } from '../film/math.ts';
import { NOW, T, VISITS } from './script.ts';

/** The clock in the snow: how high the middle of its dial is, and how large the frame around it. */
export const CLOCK = { y: 15.5, r: 3.9 } as const;
/** The way into it goes below the hands, so its middle is lower than that of the dial. */
export const AXIS = 13.94;
/** The pictures of the clock that a reader turns (../../pictures/clock.ts): how far they go from the middle of the dial, in sizes of its frame, and where the window of the pendulum is. */
export const PICTURE = { side: 1.56, up: 2.0, down: 2.86, marks: 0.627, hand: 0.66, window: { top: 1.4, low: 2.76, half: 0.58 } } as const;
/** Behind this line is the time inside of the clock. */
export const GATE = -1.4;
/** The size of a frame on the way back, and how large its opening is. */
export const FRAME = { r: 2.2, open: 0.735 } as const;
/** The plate with the name of a step: how far below the middle of its frame and how far in front of it, and how high it is. */
export const PLATE = { below: FRAME.r * 1.07, before: 0.5, high: 0.44 } as const;
/** How far inside each step hangs. Between the two records there is a gap. */
export const DEEP: Readonly<Record<number, number>> = { 9: -18, 8: -38, 7: -58, 6: -78, 5: -110, 4: -130, 3: -150, 2: -170 };

/** How many of the frames can be before an eye at `z`, or around it. The deepest ones are, because the eye has passed the others. */
export const ahead = (z: number) => VISITS.filter(({ step }) => DEEP[step]! < z + 1).length;

/** How far the large hand has gone back, in turns. It opens the clock as it goes. */
export const turned = (t: number) => ease.inOut(win(T.turns, T.open, t)) * (1 - ease.inOut(win(T.closes, T.closed, t)));
/** How much ice is on the clock, 0..1. */
export const frost = (t: number) => ease.inOut(win(T.frost, T.frozen, t)) * (1 - ease.inOut(win(T.thaws, T.thaws + 0.34, t)));
/** The step at which the reader is, on the line from 1 to 10. Between two numbers they are on the way. */
export function when(t: number): number {
  let [step, left] = [NOW, T.dives as number];
  for (const { step: next, at, goes } of VISITS) {
    if (t < at) return lerp(step, next, win(left, at - 0.06, t));
    [step, left] = [next, goes];
  }
  return lerp(step, NOW, win(left, T.home, t));
}
/** How much light is in the mark of a step. At the beginning all of them glow a little. On the way back, those behind the answer light up and stay. */
export function light(step: number, t: number, behind: boolean): number {
  const there = 1 - frost(t);
  const all = 0.34 * (1 - ease.inOut(win(T.turns, T.turns + 0.3, t)));
  const lights = during(t, T.marks + (step - 1) * 0.052, T.marked + 0.3 + (step - 1) * 0.02, 0.09); // one after the other, as they were made
  const visit = VISITS.find((one) => one.step === step);
  const found = step === NOW ? win(T.turns, T.turns + 0.2, t) : visit && behind ? ease.out(win(visit.at - 0.08, visit.at + 0.1, t)) : 0;
  return there * clamp(Math.max(all, lights, found));
}
/** The day begins when the reader is back. */
export const dawn = (t: number) => ease.inOut(win(T.home - 0.1, T.closed, t));
/** How far a scene has sunk away, so that the way goes on through its frame. From the last one we go back home, so it stays as it is. */
export const sunk = (step: number, t: number) => { const { goes } = VISITS.find((one) => one.step === step)!; return step === VISITS.at(-1)!.step ? 0 : ease.inOut(win(goes - 0.02, goes + 0.13, t)); };
/** How far the pendulum is out, from -1 to 1. It stands still in the frost, and needs three seconds to go there and back. */
export const swings = (t: number, clock: number) => Math.sin(clock * 2.1) * (1 - frost(t));
/** How much of the light inside is that of the evening, and how thick the mist is between the two records. */
export const evening = (t: number) => 1 - ease.inOut(win(5.2, 6.2, when(t)));
export const mist = (t: number) => (1 - ease.inOut(win(6.1, 7, when(t)))) * ease.inOut(win(5.1, 5.7, when(t)));
