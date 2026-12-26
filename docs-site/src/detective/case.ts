/** The case that a reader follows with the lens: why the parcel went North. Each clue is a step that foottrace names on the way back, with its line of the answer. */
import { STEPS } from '../clock/script.ts';
import { after, evening, night } from '../snow/answers.ts';
import { MARK, NIGHT, sled } from '../snow/story.ts';

export const CASE = `Mia lives in the ${evening.record.initialState['town.Mia']}. Why did her parcel go ${after(night, 3)['sled']}?`;

export interface Clue {
  /** The print in the snow. 0 is the first step of the night. */
  readonly print: number;
  /** The step on the clock. */
  readonly step: number;
  readonly says: string;
  /** What foottrace prints about it. */
  readonly line: string;
}
const lines = sled.text.split('\n').map((line) => line.trim());
/** The newest step first, as the way goes back. */
export const CLUES: readonly Clue[] = sled.ids.map((id, i) => {
  const print = NIGHT.findIndex((track) => track.id === id);
  const line = lines.find((one) => one.includes(`(${id})`))!;
  return { print, step: STEPS.night[print]!, says: NIGHT[print]!.says!, line: i === sled.ids.length - 1 ? `${line} ${MARK}` : line };
});
/** A print that is no clue, and why. */
export const OTHER = NIGHT.flatMap(({ id, name }, print) => (sled.ids.includes(id) ? [] : [{ print, says: `${name}: it ran later, so it is not a reason.` }]));
