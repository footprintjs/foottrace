/** The film of the home page: its clock in seconds, and its words. What the tracks say comes from the two records (tale.ts). */
export const T = {
  // the night: a flow runs, and each step leaves one track
  first: 1.2, every: 1.15, loaded: 6.7,
  // somebody asks
  asks: 9.4,
  // without tracks
  wind: 15, guess: 16.6,
  // the tracks are there
  title: 21.2,
  // back along them, from the answer to where they begin
  back: 27.2, step: 2.3, ends: 37.2,
  // the record before it: an app
  app: 44.6, plays: 46.2, each: 0.75, agent: 51.6, person: 54.6,
  // the end
  dawn: 60.4, end: 67.4,
} as const;

/** The tracks on the way back, the newest first: in the record of the night, and then in the one of the evening before it. */
export const BACK = { night: [3, 2, 1, 0], evening: [3, 1] } as const;

export interface Beat {
  readonly id: string;
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly h: string;
  readonly s: string;
  /** The moment to show when less motion is asked for. */
  readonly still: number;
}
export const BEATS: readonly Beat[] = [
  { id: 'start', name: 'Every step', from: 0, to: T.asks - 0.3, h: 'Every step leaves a track.', s: 'foottrace keeps a record of each step in a flow, or in an app that people and AI agents use. Go back later, and ask why.', still: 8 },
  { id: 'asks', name: 'Someone asks', from: T.asks, to: T.wind - 0.2, h: 'Then someone asks why.', s: 'Mia lives in the South. Her parcel went North.', still: 13 },
  { id: 'guess', name: 'Without tracks', from: T.wind, to: T.title - 0.4, h: 'Without tracks, you can only guess.', s: 'You see where it ended. Nothing shows the way there.', still: 19 },
  { id: 'title', name: 'foottrace', from: T.title, to: T.back - 0.3, h: 'foottrace.', s: 'Here each step leaves what it wrote and read. So the way back is still there.', still: 25.6 },
  { id: 'back', name: 'Walk back', from: T.back, to: T.ends - 0.2, h: 'Walk back.', s: 'North, because there was no town. No town, because the list had none for Mia.', still: 36.2 },
  { id: 'ends', name: 'Where it ends', from: T.ends, to: T.app - 0.3, h: 'Here the record ends. And it says so.', s: 'The list came from outside. You take the question to the record before this one.', still: 41.2 },
  { id: 'app', name: 'An app', from: T.app, to: T.agent - 0.4, h: 'An app leaves the same tracks.', s: 'People and AI agents act in it, and nobody has to follow a plan.', still: 50.6 },
  { id: 'agent', name: 'The answer', from: T.agent, to: T.dawn - 0.2, h: 'An AI agent had emptied Mia’s town.', s: 'It could, because a person had opened the list. Both steps are in the record, and who acted is kept beside it.', still: 56.8 },
  { id: 'rest', name: 'Go back and look', from: T.dawn + 0.9, to: Infinity, h: 'Don’t guess. Go back and look.', s: '', still: T.end },
];

/** The words of a headline, sentence by sentence, each with its place in the headline. */
export function sentences(h: string): readonly (readonly { readonly word: string; readonly n: number }[])[] {
  let n = 0;
  return h.split(/(?<=[.?]) /).map((one) => one.split(' ').map((word) => ({ word, n: n++ })));
}
