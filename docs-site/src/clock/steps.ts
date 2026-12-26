/** The ten steps, and what was true right after each one. The values come from foottrace, which reads them out of the two records. */
import { after, evening, led, night, writer, type Saved } from '../snow/answers.ts';
import { EVENING, MARK, NIGHT, NOT_TAKEN, lit, who } from '../snow/story.ts';
import { NOW, STEPS, VISITS, WAY } from './script.ts';

export interface Value {
  readonly key: string;
  /** `undefined`: no step had written it yet. */
  readonly value: string | undefined;
  /** This step wrote it. */
  readonly fresh: boolean;
  /** The step that wrote it. Without one, the record began with it. */
  readonly from?: number;
}
export interface Step {
  /** 1 is the first one, and 10 is now. */
  readonly no: number;
  readonly record: 'evening' | 'night';
  readonly name: string;
  readonly line: string;
  /** Whether it is on the way back from the answer. */
  readonly behind: boolean;
  readonly by?: string;
  readonly call: string;
  readonly values: readonly Value[];
  /** Why there was this step at all, and the step to go to for it. */
  readonly why: { readonly says: string; readonly step?: number };
}
/** What a step did, in the page's own words. checks/clock.test.mjs holds each name, town and answer in them against the records. */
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

/** What led to a step, as foottrace finds it. Only the way from one record to the one before it is told by the page. */
function because(record: Step['record'], saved: Saved, n: number, by?: string): Step['why'] {
  const { parentEdges: [edge], incompleteSources } = led(saved, n);
  if (edge) {
    const step = STEPS[record][saved.record.commitLog.findIndex(({ runtimeStageId }) => runtimeStageId === edge.parent.runtimeStageId)]!;
    return edge.kind === 'control' ? { says: `The answer in step ${step} was: ${saved.controlDeps![led(saved, n).runtimeStageId]!.label}.`, step } : { says: `It read ${edge.key}. Step ${step} wrote it.`, step };
  }
  if (incompleteSources?.includes('args')) { const step = STEPS.evening.at(-1)!; return { says: `The list came from outside, so this record ends here. Step ${step} sent it, in the record before.`, step }; }
  if (!n) return { says: 'Here the first record begins.' };
  return { says: by ? `It read nothing. ${by[0]!.toUpperCase()}${by.slice(1)} did it.` : 'It read nothing.' };
}

function steps(record: Step['record'], saved: Saved, all: typeof EVENING): Step[] {
  return all.map((track, n) => {
    const state = after(saved, n);
    const by = saved.who && who(track.id);
    return {
      no: STEPS[record][n]!, record, name: track.name, line: LINES[record][n]!, behind: lit(track), ...(by && { by }), call: `stateAt(${record}, ${n})`, why: because(record, saved, n, by),
      values: SHOWN[record].map((path) => {
        const [value, wrote] = [read(state, path), writer(saved, path, n)];
        return { key: path.join('.'), value: value === undefined ? undefined : JSON.stringify(value), fresh: wrote === n, ...(wrote !== undefined && { from: STEPS[record][wrote]! }) };
      }),
    };
  });
}
export const ALL: readonly Step[] = [...steps('evening', evening, EVENING), ...steps('night', night, NIGHT)];

/** The one value that the film follows through the steps. */
const FOLLOWS: Readonly<Record<number, string>> = { 10: 'sled', 9: 'sled', 8: 'town', 7: 'town', 6: 'book.Mia', 5: 'town.Mia', 4: 'town.Mia', 3: 'town.Mia', 2: 'town.Mia', 1: 'town.Mia' };
/** What the film shows of the records. It goes to the browser as plain values. */
export interface Told {
  readonly steps: readonly { readonly name: string; readonly behind: boolean; readonly by?: string; readonly key: string; readonly value: string }[];
  /** The branch that the program took, and the way that it did not take. */
  readonly answer: string;
  readonly notTaken: string;
  /** What foottrace prints where the record ends. */
  readonly mark: string;
  /** The towns that the app shows after each of its steps, and whether the list was open and sent. */
  readonly app: readonly { readonly towns: readonly (readonly [name: string, town: string])[]; readonly open: boolean; readonly sent: boolean }[];
  /** The list as the program took it. */
  readonly book: readonly (readonly [name: string, town: string])[];
}
const NAMES = ['Leo', 'Mia', 'Zoe'] as const;
export const told = (): Told => ({
  steps: ALL.map(({ no, name, behind, by, values }) => {
    const { key, value } = values.find(({ key }) => key === FOLLOWS[no])!;
    return { name, behind, ...(by && { by }), key, value: value! };
  }),
  answer: night.controlDeps!['no-town#3']!.label!,
  notTaken: NOT_TAKEN,
  mark: MARK,
  app: EVENING.map((_, n) => {
    const state = after(evening, n);
    return { towns: NAMES.map((name) => [name, String(state[`town.${name}`])] as const), open: state['open'] === true, sent: state['sent'] === true };
  }),
  book: Object.entries(after(night, 0)['book'] as Record<string, string>),
});

/** Stops the build if the film does not go back over the steps that foottrace names, or if a step has nothing to show. */
export function agrees(): void {
  if (ALL.length !== NOW || ALL.some(({ line, no }, i) => !line || no !== i + 1)) throw new Error('The clock does not have the steps of the records.');
  const behind = ALL.filter((step) => step.behind).map(({ no }) => no).reverse();
  if (behind.join() !== WAY.join() || !WAY.every((no) => VISITS.some(({ step }) => step === no))) throw new Error('The film no longer follows the way back of the records.');
  if (told().steps.some(({ value }) => value === undefined)) throw new Error('A step has no value to show.');
}
