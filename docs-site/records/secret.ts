// A secret in a record: the program works with the real value, and this entry holds REDACTED. The mark is for one write. "Features" shows both.
import { EventLog, RecordFrame, SharedMemory } from 'foottrace/write';

const state = new SharedMemory(undefined, {});
const log = new EventLog(state.getState());
const frame = new RecordFrame(state, log);
frame.write(frame.at([], 'phone'), '555-0142', 'set', { whole: true });
frame.commit(() => ({ stage: 'Take the call', stageId: 'call', runtimeStageId: 'call#0' }));

export const record = log.list();
export const inProgram = state.getState()['phone'];
export const inRecord = record[0]!.overwrite['phone'];
