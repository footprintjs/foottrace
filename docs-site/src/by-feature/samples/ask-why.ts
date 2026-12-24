import { night, paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import {
  controlDepsFromMap, formatSlice,
  keysReadFromMap, sliceForKey,
} from 'foottrace';

// `night` is a saved run, from a file.
const reads = keysReadFromMap(night.reads);
const controlDeps =
  controlDepsFromMap(night.controlDeps);

// Why did the sled go North?
const why = sliceForKey(
  night.commitLog, 'sled', reads,
  { controlDeps },
);
console.log(formatSlice(why));
// #endregion
export const answer = { title: 'What it prints', lines };
