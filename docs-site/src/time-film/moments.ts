/** The ten steps that the slider stops at, and what was true right after each one. The values come from foottrace, which reads them out of the two records. */
import { after, evening, night, type Saved } from '../snow/answers.ts';
import { EVENING, MARK, NIGHT, NOT_TAKEN, lit, who } from '../snow/story.ts';
import { FOUND, STEPS } from './script.ts';

export interface Value { readonly key: string; /** `undefined`: no step had written it yet. */ readonly value: string | undefined; /** This step wrote it. */ readonly fresh: boolean }
export interface Step {
  readonly record: 'evening' | 'night';
  readonly name: string;
  readonly line: string;
  /** What the record says when somebody asks why the parcel went North. Only the steps on the way back have it. */
  readonly says?: string;
  readonly by?: string;
  readonly call: string;
  readonly values: readonly Value[];
}
/** What a step did, in the page's own words. `agrees` in ../snow/story.ts holds them against the records. */
const LINES = {
  evening: ['The app shows its list. Mia’s town is South.', 'A person opens the list, so that it can be changed.', 'A person writes a town for Leo: East.', 'An AI agent empties two towns. One of them is Mia’s.', 'A person sends the list. Mia has no town in it.'],
  night: ['A program takes the list as it is.', 'It looks for Mia’s town, and there is none.', 'It has to choose. The answer is: No town.', 'So the first sled is the one. It goes North.', 'Parcel 4 is on the sled. This is now.'],
} as const;
/** What is shown of the state: the path of each value. */
const SHOWN = {
  evening: [['open'], ['town.Leo'], ['town.Mia'], ['town.Zoe'], ['sent']],
  night: [['book', 'Mia'], ['town'], ['sled'], ['loaded']],
} as const;
const read = (state: Record<string, unknown>, path: readonly string[]): unknown => path.reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], state);

function steps(record: Step['record'], saved: Saved, all: typeof EVENING): Step[] {
  return all.map(({ id, name, says }, n) => {
    const before = n ? after(saved, n - 1) : saved.record.initialState;
    const state = after(saved, n);
    return {
      record, name, line: LINES[record][n]!, ...(says && { says }), ...(saved.who && { by: who(id) }), call: `stateAt(${record}, ${n})`,
      values: SHOWN[record].map((path) => {
        const value = read(state, path);
        return { key: path.join('.'), value: value === undefined ? undefined : JSON.stringify(value), fresh: value !== read(before, path) };
      }),
    };
  });
}
export const ALL: readonly Step[] = [...steps('evening', evening, EVENING), ...steps('night', night, NIGHT)];

/** What the picture shows of it. It goes to the browser as plain values. */
export interface Tale {
  readonly steps: readonly Pick<Step, 'name' | 'says' | 'by'>[];
  readonly notTaken: string;
  /** What foottrace prints where the record ends. */
  readonly mark: string;
  /** The towns that the app shows after each step. */
  readonly towns: readonly (readonly (readonly [name: string, town: string])[])[];
}
export const tale = (): Tale => ({
  steps: ALL.map(({ name, says, by }) => ({ name, ...(says && { says }), ...(by && { by }) })),
  notTaken: NOT_TAKEN,
  mark: MARK,
  towns: EVENING.map((_, n) => ['Leo', 'Mia', 'Zoe'].map((name) => [name, String(after(evening, n)[`town.${name}`])] as const)),
});

/** Stops the build if the records say that other steps are on the way back, or if a step has no words. */
export function agrees(): void {
  const on = [...EVENING, ...NIGHT].flatMap((track, i) => (lit(track) ? [i] : [])).reverse().join();
  if (on !== FOUND.map(([step]) => step).join()) throw new Error('The film no longer follows the way back of the records.');
  if (ALL.length !== STEPS.evening.length + STEPS.night.length || ALL.some(({ line }) => !line)) throw new Error('The slider does not have the steps of the records.');
}
