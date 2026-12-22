/** What the page "Features" shows: answers of this repository's foottrace to the runs in ../../records. */
import { HONESTY_CODES, readStoredRecord } from 'foottrace';
import cut from '../../records/cut.json';
import { inProgram, inRecord } from '../../records/secret.ts';
import library from '../../../package.json';
import { after, night, onward } from '../snow/answers.ts';
import { MARK, NIGHT, sled } from '../snow/story.ts';

/** Each step of the night, with everything that was there right after it. `fresh`: this step wrote it. */
export const moments = NIGHT.map(({ id, name }, n) => {
  const wrote = Object.keys(night.record.commitLog[n]!.overwrite);
  return { id, name, state: Object.entries(after(night, n)).map(([key, value]) => ({ key, value: JSON.stringify(value, null, 1).replace(/\n */g, ' '), fresh: wrote.includes(key) })) };
});

/** What was left of the night that was killed. */
export const left = [...readStoredRecord(cut.entries).logs.values()][0]!;
export const secret = { inProgram: String(inProgram), inRecord: String(inRecord) };
export const answers = { back: sled.text, forward: onward(night, 'sled'), mark: MARK };
/** The night as one line of JSON, with what the answers on this page need: what each step read, and the decisions. */
export const size = JSON.stringify({ ...night.record, reads: night.reads, controlDeps: night.controlDeps }).length;
export const CODES = Object.keys(HONESTY_CODES).length;

/** Stops the build if a word on the page is not what the records and the library say. */
export function agree(): void {
  const must = (true_: unknown, what: string) => { if (!true_) throw new Error(`Features and the record disagree: ${what}`); };
  must(NIGHT.every(({ id }, i) => sled.ids.includes(id) === i < 4), 'four steps lead back from the sled');
  must(/fed \[exact\] 'loaded' set by Load the sled/.test(answers.forward), 'the sled went on into the last step');
  must(cut.signal === 'SIGKILL' && left.commitLog.length === 3 && !left.complete, 'three steps are left of the night that was killed');
  must(secret.inProgram === '555-0142' && secret.inRecord === 'REDACTED', 'the secret');
  must(!('dependencies' in library) && !('peerDependencies' in library), 'foottrace needs no other package');
}
