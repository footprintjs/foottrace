import { night, paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import {
  formatForwardSlice, forwardSliceForKey,
  keysReadFromMap,
} from 'foottrace';

// `night` is a saved run, from a file.
const reads = keysReadFromMap(night.reads);

// Who used the sled, and what came of it?
const went = forwardSliceForKey(
  night.commitLog, 'sled', reads,
);
console.log(formatForwardSlice(went));
// #endregion
export const answer = { title: 'What it prints', lines };
