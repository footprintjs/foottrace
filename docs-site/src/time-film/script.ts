/**
 * The film of the home page has two clocks. One is the time of the film, in seconds: what is told, and when.
 * The other is the time that it travels through: the ten steps of two records, one after the other. WHEN says where
 * on that line the film is at each second. A visitor who takes the slider moves on the same line.
 */
export const STEPS = { evening: [0, 1, 2, 3, 4], night: [5, 6, 7, 8, 9] } as const;
/** The last step, and with it the present. */
export const NOW = 9;
/** Between the two records. Here no track of the night is there yet. */
export const BEFORE_THE_NIGHT = 4.5;

export const T = {
  // the night runs, and then its time runs backwards and forwards
  runs: 0.7, every: 1, pulls: 7, pulled: 10, returns: 10.7, returned: 12.8,
  // somebody asks
  asks: 14,
  // without a record
  wind: 18.6, guess: 20.2,
  // with one
  title: 24.8,
  // back, one step after the other, to where the record of the night begins
  back: 30.6, step: 2.5, ends: 40.3,
  // the record before it: an app
  app: 47.4, agent: 54.2, before: 57.2, person: 60.2,
  // and back to the present
  rest: 64.4, home: 68, end: 72,
} as const;

/** The steps on the way back, and when the film gets there: first in the record of the night, then in the one of the evening. */
export const FOUND: readonly (readonly [step: number, at: number])[] = [
  ...[8, 7, 6, 5].map((step, i) => [step, T.back + 1 + i * T.step] as const), [3, T.agent + 0.8], [1, T.person + 0.8],
];
/** Goes to a step within a second, and stays there. */
const to = (step: number, at: number, stays: number): readonly (readonly [number, number])[] => [[at + 0.9, step], [at + 0.9 + stays, step]];
export const WHEN: readonly (readonly [at: number, step: number])[] = [
  [T.runs, BEFORE_THE_NIGHT], ...STEPS.night.flatMap((step, i) => [[T.runs + i * T.every + 0.6, step], [T.runs + (i + 1) * T.every, step]] as const),
  [T.pulls, NOW], [T.pulled, BEFORE_THE_NIGHT], [T.returns, BEFORE_THE_NIGHT], [T.returned, NOW], [T.back, NOW],
  ...[8, 7, 6].flatMap((step, i) => to(step, T.back + i * T.step, T.step - 0.9)), ...to(5, T.back + 3 * T.step, T.app - T.back - 3 * T.step - 0.9),
  [T.app + 2, 4], [T.agent, 4], [T.agent + 0.9, 3], [T.before, 3], [T.before + 0.9, 2], [T.person, 2], [T.person + 0.9, 1],
  [T.rest, 1], [T.home, NOW],
];

export interface Beat {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly h: string;
  readonly s: string;
  /** Whether it shows what was true at the step where it is. */
  readonly state?: true;
}
export const BEATS: readonly Beat[] = [
  { id: 'start', from: 0, to: T.asks - 0.4, h: 'Go back in time.', s: 'foottrace keeps a record of each step in a program, or in an app that people and AI agents use. Pull the time back, and see what was true at that step.', state: true },
  { id: 'asks', from: T.asks, to: T.wind - 0.2, h: 'Then someone asks why.', s: 'Mia lives in the South. Her parcel went North.' },
  { id: 'guess', from: T.wind, to: T.title - 0.4, h: 'Without a record, you can only guess.', s: 'You see how it is now. What was before is gone.' },
  { id: 'title', from: T.title, to: T.back - 0.3, h: 'foottrace.', s: 'Here each step leaves what it wrote and read. So the way back is still there.' },
  { id: 'back', from: T.back, to: T.ends - 0.2, h: 'Pull the time back.', s: 'North, because there was no town. No town, because the list had none for Mia.', state: true },
  { id: 'ends', from: T.ends, to: T.app - 0.3, h: 'Here the record ends. And it says so.', s: 'The list came from outside. So you go on in the record before this one.', state: true },
  { id: 'app', from: T.app, to: T.agent - 0.2, h: 'You can go back in an app too.', s: 'People and AI agents act in it, and nobody has to follow a plan.', state: true },
  { id: 'agent', from: T.agent, to: T.rest - 0.2, h: 'An AI agent had emptied Mia’s town.', s: 'One step before, it was still South. The agent could empty it because a person had opened the list. Who acted is kept beside the record.', state: true },
  { id: 'rest', from: T.rest + 1.2, to: Infinity, h: 'Don’t guess. Go back and look.', s: '', state: true },
];
