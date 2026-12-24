import { night, paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import {
  commitValueAt, findLastWriter,
  formatTimeline, keysReadFromMap, keyTimeline,
} from 'foottrace';

// `night` is a saved run, from a file.
const { commitLog } = night;
const reads = keysReadFromMap(night.reads);

// Who changed the sled, and who read it
const life = keyTimeline(commitLog, 'sled', reads);
console.log(formatTimeline(life));

// Who wrote the town last, and which one?
const last = findLastWriter(commitLog, 'town')!;
const town = commitValueAt(commitLog, last.idx!, 'town');
console.log(last.stage, '→', { town });
// #endregion
export const answer = { title: 'What it prints', lines };
