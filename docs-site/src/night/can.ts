/** What foottrace can do: the words of each thing, its picture, and the real answer that goes with each step of the picture. */
import type { Name } from '../shots/seen.ts';
import { answers, CODES, left, moments, secret, size } from '../features/shown.ts';
import cut from '../../records/cut.json';

export interface Can {
  readonly id: string;
  readonly shot: Name;
  readonly name: string;
  /** For the home page: one sentence. */
  readonly what: string;
  /** For Features: all of it. */
  readonly more: readonly string[];
  readonly call: string;
  /** Where to read on: a guide, or a place on this site. */
  readonly on: readonly [path: string, name: string];
  /** What the record says at each step of the picture. */
  readonly says?: readonly string[];
  /** A question, and all that foottrace prints. */
  readonly asks?: readonly [question: string, answer: string];
  readonly values?: readonly (readonly [what: string, value: string])[];
}
const rows = (text: string, from: number, to: number) => text.split('\n').slice(from, to).map((row) => row.trim().split(' — live')[0]!);

export const CAN: readonly Can[] = [
  {
    id: 'why', shot: 'why', name: 'Ask why.', what: 'Start at one value. foottrace goes back through what each step had read, to where the value comes from.',
    more: ['Start at one value. foottrace goes back through what each step had read, to where the value comes from. If the run kept its decisions, it goes through those too.', 'The answer is short text. You can read it, and you can give it to an AI agent.'],
    call: 'sliceForKey', on: ['guides/walk-back/', 'Walk back and forward'], says: rows(answers.back, 1, 5), asks: ['Why did the sled go North?', answers.back],
  },
  {
    id: 'moments', shot: 'moment', name: 'Go back to any moment.', what: 'Pick a step, and see everything that was there right after it.',
    more: [], call: 'timeTravel', on: ['guides/time-travel/', 'Time travel'],
    says: moments.map(({ state }) => `{ ${state.map(({ key, value }) => `${key}: ${value.startsWith('{') ? '{ … }' : value}`).join(', ')} }`),
  },
  {
    id: 'forward', shot: 'forward', name: 'See where it went.', what: 'The other direction: which steps used a value later, and what they made of it.',
    more: ['The other direction: which steps used a value later, and what they made of it.'],
    call: 'forwardSliceForKey', on: ['guides/walk-back/', 'Walk back and forward'], says: rows(answers.forward, 1, 4), asks: ['Who used the sled?', answers.forward],
  },
  {
    id: 'honest', shot: 'ends', name: 'Hear what it does not know.', what: 'A record holds what was written down, and nothing more. Where a step used something that its writer marked as outside, the answer says so.',
    more: ['A record holds what was written down, and nothing more. When a step used something that its writer marks as outside, such as the input of the run, the answer says so. A constant in the code or a clock leaves no mark.', `The library has ${CODES} codes for how sure an answer is, and one sentence for each.`],
    call: 'HONESTY_CODES', on: ['how-it-works/#ends', 'Where the tracks end'], says: rows(answers.back, 3, 6),
  },
  {
    id: 'kept', shot: 'dies', name: 'Keep it when the program dies.', what: 'Each commit can go to a file as soon as its step is done. We killed this program in its fourth step.',
    more: ['Each commit can go to a file as soon as its step is done. We ran the same program again and killed it half a second into its fourth step. The first three were in the file. A commit that is still on its way to the disk would be lost.', 'footprintjs wrote the file and opens it again. foottrace gets the entries, and shows how far the record goes.'],
    call: 'readStoredRecord', on: ['guides/record-contract/#a-stored-record', 'A stored record'],
    says: [...left.commitLog.map(({ runtimeStageId }, i) => `commit ${i + 1}: ${runtimeStageId}`), cut.signal, `${left.commitLog.length} commits, complete: ${left.complete}`],
  },
  {
    id: 'secret', shot: 'secret', name: 'Keep secrets out.', what: 'Mark a value as secret when you write it. The program works with the real one, and the entry holds REDACTED.',
    more: ['Mark a value as secret when you write it. The program works with the real one, and the entry holds REDACTED instead. The mark is for this one write, so mark every copy too.'],
    call: 'foottrace/write', on: ['guides/record-contract/#writing-a-record', 'Writing a record'], values: [['In the program', secret.inProgram], ['In the record', secret.inRecord]],
  },
  {
    id: 'plain', shot: 'plain', name: 'Plain data, and nothing else to install.', what: 'A record is JSON. Put it in a file, a table or a bug report, and read it somewhere else.',
    more: ['A record is JSON. Put it in a file, a table or a bug report, and read it somewhere else. The library to read it needs no engine, no AI provider and no other package.'],
    call: 'npm install foottrace', on: ['guides/record-contract/', 'The record contract'], values: [['This whole night, with its reads and decisions', `${size.toLocaleString('en-US')} characters`], ['Other packages it needs', '0']],
  },
];
