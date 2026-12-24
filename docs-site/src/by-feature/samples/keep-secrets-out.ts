import { paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import {
  EventLog, RecordFrame, SharedMemory,
} from 'foottrace/write';

const heap = new SharedMemory(undefined, {});
const log = new EventLog(heap.getState());
const frame = new RecordFrame(heap, log);

const phone = frame.at([], 'phone');
const secret = { whole: true };
frame.write(phone, '555-0142', 'set', secret);
frame.commit(() => ({
  stage: 'Take the call', stageId: 'call',
  runtimeStageId: 'call#0',
}));

console.log('program:', heap.getState());
console.log('record: ', log.list()[0]!.overwrite);
// #endregion
export const answer = { title: 'What it prints', lines };
