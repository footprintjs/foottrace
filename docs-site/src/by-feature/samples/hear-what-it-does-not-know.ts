import { night, paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import {
  forwardSliceForKey, HONESTY_CODES,
  keysReadFromMap,
} from 'foottrace';

// `night` is a saved run, from a file.
const reads = keysReadFromMap(night.reads);

// Ask with a typing mistake in the name,
// and without what the steps have read.
const typo = forwardSliceForKey(
  night.commitLog, 'sledd', reads,
);
const blind = forwardSliceForKey(
  night.commitLog, 'sled', keysReadFromMap({}),
);
for (const { code } of [...typo.notes, ...blind.notes]) {
  console.log(code);
  console.log('  ' + HONESTY_CODES[code]);
}
// #endregion
export const answer = { title: 'What it prints', lines };
