/**
 * The words that stand beside the prints: one question that goes back through two real records.
 * `agrees` runs while the site is built. It stops the build if the steps, what they wrote or the answers are not what the records hold.
 */
import { after, evening, night, why, type Saved } from './answers.ts';

interface Track {
  readonly id: string;
  readonly name: string;
  /** What the record says about this step. Only the steps on the way back have it. */
  readonly says?: string;
}
/** The app on the screen. The words for each action are the page's own, and the record has its ID. */
export const EVENING: readonly Track[] = [
  { id: 'stimulus:structure-swap#0', name: 'The page is ready' },
  { id: 'list.open-list#1', name: 'Open the list', says: 'A person had opened it.' },
  { id: 'list.set-leo#2', name: 'Write Leo’s town' },
  { id: 'list.remove-old#3', name: 'Remove old towns', says: 'An AI agent had emptied Mia’s town.' },
  { id: 'list.send-list#4', name: 'Send the list' },
];
/** The flow. The names are the names of its stages. */
export const NIGHT: readonly Track[] = [
  { id: 'take-list#0', name: 'Take the list', says: 'The list came from outside. This record ends here, and it says so. You take the question to the next one.' },
  { id: 'find-town#1', name: 'Find the town', says: 'Mia’s town was empty.' },
  { id: 'is-there-a-town#2', name: 'Is there a town?', says: 'The answer was: No town.' },
  { id: 'no-town#3', name: 'First sled', says: 'It wrote North.' },
  { id: 'load#4', name: 'Load the sled' },
];
/** The way that the flow did not take. */
export const NOT_TAKEN = 'Sled of that town';
const WHO: Record<string, string> = { system: 'the app', user: 'a person', agent: 'an AI agent' };
export const who = (id: string): string => WHO[evening.who![id]!]!;

/** The two questions: about the sled in the night, and then about Mia's town in the evening. */
export const sled = why(night, 'sled');
export const town = why(evening, 'town.Mia');
export const MARK = sled.text.split('\n').at(-1)!.trim();
/** Whether a step is on the way back from the answer. */
export const lit = ({ id }: Track): boolean => sled.ids.includes(id) || town.ids.includes(id);

export function agrees(): void {
  const must = (true_: unknown, what: string) => { if (!true_) throw new Error(`The page and the record disagree: ${what}`); };
  const steps = (saved: Saved) => saved.record.commitLog.map(({ runtimeStageId }) => runtimeStageId).join();
  // the values that each step set, the values that it merged in, and its row for each write
  const wrote = (saved: Saved, what: readonly object[]) => JSON.stringify(saved.record.commitLog.map(({ overwrite, updates, trace }) => [overwrite, updates, trace.map(({ verb, path }) => [verb, path])])) === JSON.stringify(what.map((values) => [values, {}, Object.keys(values).map((key) => ['set', key])]));
  must(steps(evening) === EVENING.map(({ id }) => id).join(), 'the steps of the evening');
  must(steps(night) === NIGHT.map(({ id }) => id).join(), 'the steps of the night');
  must(night.record.commitLog.every(({ stage }, i) => stage === NIGHT[i]!.name), 'the names of the stages');
  must(wrote(evening, [{}, { open: true }, { 'town.Leo': 'East' }, { 'town.Mia': '', 'town.Zoe': '' }, { sent: true }]), 'what each step of the evening wrote');
  const book = Object.fromEntries(Object.entries(after(evening, 4)).filter(([key]) => key.startsWith('town.')).map(([key, town]) => [key.slice('town.'.length), town]));
  must(JSON.stringify(after(night, 0)['book']) === JSON.stringify(book), 'the night got the list of that evening');
  must(wrote(night, [{ book }, { town: '' }, {}, { sled: 'North' }, { loaded: 'parcel 4: North' }]), 'what each step of the night wrote');
  must([...EVENING, ...NIGHT].every((track) => lit(track) === !!track.says), 'the steps on the way back');
  must(evening.record.initialState['town.Mia'] === 'South', 'Mia lives in the South');
  must(after(night, 3)['sled'] === 'North', 'her parcel went North');
  must(night.controlDeps!['no-town#3']!.deciderId === 'is-there-a-town#2' && night.controlDeps!['no-town#3']!.label === 'No town', 'the answer was: No town');
  must(after(night, 1)['town'] === '' && (after(night, 0)['book'] as Record<string, string>)['Mia'] === '', 'Mia’s town was empty');
  must(MARK.startsWith('⚠ also consumed args'), 'the list came from outside');
  must(after(evening, 2)['town.Mia'] === 'South' && after(evening, 3)['town.Mia'] === '' && who('list.remove-old#3') === WHO['agent'], 'an AI agent had emptied it');
  must(after(evening, 1)['open'] === true && who('list.open-list#1') === WHO['user'], 'a person had opened the list');
}
