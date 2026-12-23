/** The words that stand in the pictures of the pages. All of them come from the records. `pictures/shoot.mjs` keeps what it has drawn, and a test compares it with this. */
import cut from '../../records/cut.json';
import { inProgram, inRecord } from '../../records/secret.ts';
import { tale } from '../home-film/tale.ts';
import { after, night } from '../snow/answers.ts';

const { runtimeStageId, stage, overwrite } = night.record.commitLog[4]!;
export const words = () => ({
  ...tale(),
  sled: String(after(night, 3)['sled']),
  loaded: String(after(night, 4)['loaded']),
  killed: cut.signal,
  secret: { inProgram: String(inProgram), inRecord: String(inRecord) },
  /** A part of one commit, as it is in the file. */
  commit: JSON.stringify({ runtimeStageId, stage, overwrite }, null, 2).split('\n'),
});
export type Words = ReturnType<typeof words>;
