import { paper } from '../printed.ts';
const { lines, console } = paper();
import cut from '../../../records/cut.json' with { type: 'json' };
const { entries } = cut;
// #region code
import {
  readStoredRecord, timeTravel,
} from 'foottrace';

// `entries` are the lines of a file. Its
// program was killed when its fourth step
// began.
const { logs } = readStoredRecord(entries);
for (const run of logs.values()) {
  console.log('complete:', run.complete);
  console.log('commits:', run.commitLog.length);

  const cursor = timeTravel(run.source());
  cursor.last();
  console.log(cursor.stateAt().state);
}
// #endregion
export const answer = { title: 'What it prints', lines };
