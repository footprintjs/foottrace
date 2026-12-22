// A small program that writes its own record. The quick start shows this file in two parts, and own.txt is what it prints.
// #region write
import { formatSlice, keysReadFromMap, sliceForKey, stateAt } from 'foottrace';
import { EventLog, RecordFrame, SharedMemory } from 'foottrace/write';

const state = new SharedMemory(undefined, { price: 40, parcels: 3 });
const log = new EventLog(state.getState());
const reads = {};

// One step: it reads, it writes, and then it leaves one commit.
function step(name, work) {
  const id = `${name}#${log.list().length}`;
  const frame = new RecordFrame(state, log);
  const read = (key) => {
    (reads[id] ??= []).push(key);
    return frame.read([], key);
  };
  const write = (key, value) => frame.write(frame.at([], key), value, 'set');
  work(read, write);
  frame.commit(() => ({ stage: name, stageId: name, runtimeStageId: id }));
  frame.release();
}

step('add-up', (read, write) => write('sum', read('price') * read('parcels')));
step('discount', (read, write) => write('total', read('sum') - 20));
// #endregion

// #region ask
const record = { initialState: log.getInitialState(), commitLog: log.list() };

// Go back: what was there after the first step?
console.log(stateAt(record, 0).state);

// Ask why: where does the total come from?
console.log(formatSlice(sliceForKey(record.commitLog, 'total', keysReadFromMap(reads))));
// #endregion

/** The same answer as data. The page says what is in it and not in the text. */
export const answer = sliceForKey(record.commitLog, 'total', keysReadFromMap(reads));
