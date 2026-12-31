/** What the page "How it works" shows of the two recordings: their code, one entry, and the answers of foottrace. */
import { HONESTY_CODES } from 'foottrace';
import eveningCode from '../../records/evening.mjs?raw';
import nightCode from '../../records/night.mjs?raw';
import { region } from '../code.ts';
import { after, evening, night, onward, why } from '../snow/answers.ts';
import { NOT_TAKEN } from '../snow/story.ts';

export const code = { flow: [region(nightCode, 'flow'), region(nightCode, 'run')].join('\n\n').replaceAll('export ', ''), actions: region(eveningCode, 'actions') };

/** The entry of the step that loaded the sled. */
const loading = night.record.commitLog[4]!;
export const entry = {
  id: loading.runtimeStageId,
  wrote: `loaded: ${JSON.stringify(loading.overwrite['loaded'])}`,
  read: loading.trace[0]!.readKeys!.join(),
  text: JSON.stringify(loading, null, 2),
};

const state = (saved: typeof night, n: number) => `// after ${saved.record.commitLog[n]!.runtimeStageId}\n${JSON.stringify(after(saved, n), null, 2)}`;
/** Three questions, each asked to both records: the answer in words, and what foottrace gives back. The clock answers the first one, the detective the others. */
export const questions = [
  {
    asks: 'What was there at that moment?', with: 'stateAt', why: false, lit: false,
    marked: { says: 'After “Is there a town?”, no sled was chosen yet. After “First sled”, it was North.', gives: [2, 3].map((n) => state(night, n)).join('\n') },
    open: { says: 'After “Write Leo’s town”, Mia’s town was still South. After “Remove old towns”, it was empty.', gives: [2, 3].map((n) => state(evening, n)).join('\n') },
  },
  {
    asks: 'Why is it so?', with: 'sliceForKey', why: true, lit: true,
    marked: { says: 'The sled is North because “First sled” wrote it. That step ran because there was no town in the list.', gives: why(night, 'sled').text },
    open: { says: 'Mia’s town is empty because an AI agent removed it. It could do that because a person had opened the list.', gives: why(evening, 'town.Mia').text },
  },
  {
    asks: 'Where did it go?', with: 'forwardSliceForKey', why: true, lit: false,
    marked: { says: '“Load the sled” read the sled, and wrote it on the parcel.', gives: onward(night, 'sled') },
    open: { says: 'Three actions needed the open list: “Write Leo’s town”, “Remove old towns” and “Send the list”.', gives: onward(evening, 'open') },
  },
] as const;

/** Stops the build if an answer in words is not what the records give. `agrees` in ../snow/story.ts checks the walk back. */
export function agree(): void {
  const must = (true_: unknown, what: string) => { if (!true_) throw new Error(`How it works and the record disagree: ${what}`); };
  must(!('sled' in after(night, 2)) && after(night, 3)['sled'] === 'North', 'when the sled was chosen');
  must(after(evening, 2)['town.Mia'] === 'South' && after(evening, 3)['town.Mia'] === '', 'when the town went');
  const lines = onward(night, 'sled').split('\n');
  const fed = lines.some((line, i) => line.includes('read by Load the sled ') && lines[i + 1]?.includes("fed [exact] 'loaded'"));
  must(fed && after(night, 4)['loaded'] === 'parcel 4: North', 'where the sled went');
  must((onward(evening, 'open').match(/^ {2}read by .*$/gm) ?? []).join() === ['  read by list.set-leo (list.set-leo#2) @2', '  read by list.remove-old (list.remove-old#3) @3', '  read by list.send-list (list.send-list#4) @4'].join(), 'who needed the open list');
  must(!/⚠/.test(why(evening, 'town.Mia').text) && !/20[12]\d/.test(JSON.stringify(evening.record)), 'the years are not in the record, and the answer does not mention them');
  must(code.flow.includes(`'${NOT_TAKEN}'`), 'the way that was not taken');
}

/** What the mark at the end of a way back means, in the words of the library. */
export const MEANING = HONESTY_CODES['incomplete-sources'];
export const CODES = Object.keys(HONESTY_CODES).length;
