/**
 * The film at the top of the home page. It has no time of its own: it goes on as far as a reader scrolls, so every moment
 * is a number. 0 is the top of the page, and each whole number is about one part of the story.
 */

/** The steps go from 1 to 10: five in an app, and then five in a program. The last one is now. */
export const NOW = 10;
export const STEPS = { evening: [1, 2, 3, 4, 5], night: [6, 7, 8, 9, 10] } as const;

/** What is said in each part. The first one is the heading of the page. */
export const WORDS = [
  { title: 'Go back in time.', text: 'foottrace keeps a record of each step in a program, or in an app that people and AI agents use. Go back to any step, and see what was true then.' },
  { title: 'Something went wrong.', text: 'Mia lives in the South. Her parcel went North.' },
  { title: 'Without a record, you can only guess.', text: 'You see how it is now. What was before is gone.' },
  { title: 'Here each step left its mark.', text: 'This clock counts steps, not hours. Each mark keeps what its step wrote and what it read. That is foottrace.' },
  { title: 'So turn it back.', text: 'You only look. Nothing runs again, and nothing is changed.' },
  { title: 'It wrote North.', text: 'This step took the first sled. But why that one?' },
  { title: 'The answer was: No town.', text: 'The program had asked if there is a town for Mia. Why was there none?' },
  { title: 'Mia’s town was empty.', text: 'It had looked into the list, and nothing stood there. So who made the list?' },
  { title: 'Here the record ends. And it says so.', text: 'The list came from outside. So you go on in the record before this one.' },
  { title: 'You can go back in an app too.', text: 'People and AI agents act in it, and nobody has to follow a plan. Here a person sent the list.' },
  { title: 'An AI agent had emptied Mia’s town.', text: 'Who did it is kept beside the record.' },
  { title: 'One step before, it was still South.', text: 'This is the list as it was right after that step.' },
  { title: 'A person had opened the list.', text: 'Only then could the agent change it.' },
  { title: 'Don’t guess. Go back and look.', text: '' },
] as const;
/** What its first picture shows. The still pictures and the one for links show the same. */
export const FIRST = 'An old wooden clock as high as a house stands in the snow at night, with a large pendulum of brass. Its dial is a ring of lit milky glass between ribs of iron, with ten boot prints in the place of hours, and in its open middle one sees its wheels. Beside it stands a sad girl, and her parcel is on the sled for the North.';

/** The steps that the film stops at on the way back, when it gets there, and when it goes on. */
export const VISITS: readonly { readonly step: number; readonly at: number; readonly goes: number }[] = [
  { step: 9, at: 5.06, goes: 5.76 }, { step: 8, at: 6.0, goes: 6.66 }, { step: 7, at: 6.9, goes: 7.62 }, { step: 6, at: 7.88, goes: 8.76 },
  { step: 5, at: 9.16, goes: 9.92 }, { step: 4, at: 10.14, goes: 10.84 }, { step: 3, at: 11.06, goes: 11.7 }, { step: 2, at: 11.92, goes: 12.6 },
];
/** Those of them that led to the answer, as foottrace finds them. The other two lie between them. */
export const WAY = [9, 8, 7, 6, 4, 2] as const;
/** When things happen. */
export const T = {
  asks: 0.92, asked: 1.6,
  frost: 1.62, frozen: 2.06, thaws: 2.6, marks: 2.76, marked: 3.3,
  turns: 3.72, open: 4.46, dives: 4.56,
  home: 13.42, closes: 13.36, closed: 13.78, glad: 13.9, end: 14.1,
} as const;
/** When the words of each part are there. */
export const SAYS: readonly (readonly [from: number, until: number])[] = [
  [-1, 0.42], [0.68, 1.5], [1.66, 2.5], [2.66, 3.54], [3.68, 4.6], ...VISITS.map(({ at, goes }) => [at - 0.1, goes + 0.02] as const), [13.5, 16],
];
/** Which part of the story a moment belongs to, and whether its words are there. Between the words of two parts it is still the first of the two. */
export function partOf(t: number): { readonly no: number; readonly says: boolean } {
  const no = SAYS.findLastIndex(([from]) => t >= from);
  return { no, says: t < SAYS[no]![1] };
}
/** Where the page goes to when somebody chooses a part. */
export const STOPS: readonly number[] = [0, 1.26, 2.36, 3.44, 4.5, ...VISITS.map(({ at, goes }) => at + (goes - at) * 0.62), T.end - 0.02];
