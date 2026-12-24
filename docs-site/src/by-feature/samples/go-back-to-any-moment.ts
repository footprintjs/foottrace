import { night, paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import { timeTravel } from 'foottrace';

// `night` is a saved run, from a file.
const cursor = timeTravel(night);
for (const { step, label } of cursor.stops) {
  console.log(step, label);
}

// Go to one step. What did it change, and
// what was there right after it?
cursor.jumpTo('no-town#3');
console.log('changed:', cursor.changedSince());
console.log(cursor.stateAt().state);
// #endregion
export const answer = { title: 'What it prints', lines };
