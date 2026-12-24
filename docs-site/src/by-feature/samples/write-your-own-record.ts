import { paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import { stateAt } from 'foottrace';
import {
  EventLog, RecordFrame, SharedMemory,
} from 'foottrace/write';

const begin = { price: 40, parcels: 3 };
const heap = new SharedMemory(undefined, begin);
const log = new EventLog(heap.getState());

// One step reads, writes and commits.
const frame = new RecordFrame(heap, log);
const price = frame.read([], 'price') as number;
const parcels = frame.read([], 'parcels') as number;
const sum = frame.at([], 'sum');
frame.write(sum, price * parcels, 'set');
frame.commit(() => ({
  stage: 'Add up', stageId: 'add-up',
  runtimeStageId: 'add-up#0',
}));
frame.release();

// The record can be asked at once.
const initialState = log.getInitialState();
const record = { initialState, commitLog: log.list() };
console.log(stateAt(record, 0).state);
// #endregion
export const answer = { title: 'What it prints', lines };
