/** The clock of the two long pictures, `marked` and `open`: what happens when, in seconds. A picture shows some of its moments (pictures/shots.ts). */
export const T = {
  // the night: a flow runs, and each step leaves one track
  first: 1.2, every: 1.15, loaded: 6.7,
  // back along them, from the answer to where they begin
  back: 27.2, step: 2.3,
  // the evening before it: an app, and the two tracks that answer the question
  plays: 46.2, each: 0.75, agent: 51.6, person: 54.6,
} as const;

/** The tracks on the way back, the newest first: in the record of the night, and then in the one of the evening before it. */
export const BACK = { night: [3, 2, 1, 0], evening: [3, 1] } as const;
