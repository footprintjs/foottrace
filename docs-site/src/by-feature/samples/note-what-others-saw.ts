import { paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import {
  readObservationRecord, readStoredRecord,
} from 'foottrace';
import {
  createObservationRecord, memorySink,
} from 'foottrace/write';

// Which call was it? One of step load#4.
const night = { logRunId: 'night-1', drillPath: [] };
const subject = {
  nativeAddress: night, runId: 'night-1',
  runtimeStageId: 'load#4', operationRef: 'call-1',
};

// The gateway writes what it saw.
const address = { logRunId: 'gateway', drillPath: [] };
const sink = memorySink();
const saw = createObservationRecord({
  sink, address, subject,
});
saw.note({
  event: 'gateway.response',
  observedAt: { clock: 'gateway', elapsedMs: 50 },
  facts: { status: 504 },
});
saw.close();

// Later, from the stored entries alone
const stored = readStoredRecord(sink.entries);
const report = readObservationRecord(
  stored, { address, subject },
);
console.log(report.status, report.authenticity);
for (const { event, facts } of report.rows) {
  console.log(event, { ...facts });
}
// #endregion
export const answer = { title: 'What it prints', lines };
