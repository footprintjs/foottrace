import { paper } from '../printed.ts';
const { lines, console } = paper();
import { EventLog, memorySink } from 'foottrace/write';

const sink = memorySink();
const log = new EventLog({}, { sink, address: { logRunId: 'night-1', drillPath: [] }, collects: { reads: 'keys' } });
const step = (stage: string, id: string) => ({ stage, stageId: id.split('#')[0]!, runtimeStageId: id, overwrite: {}, updates: {}, trace: [], redactedPaths: [] });
log.record(step('Find the town', 'find-town#0'), {});
log.record(step('Is there a town?', 'is-there-a-town#1'), { parent: 'find-town#0', reads: ['town'] });
log.noteRun('run.decision', {
  id: 'is-there-a-town#1',
  by: 'decide',
  chosen: 'First sled',
  evidence: {
    chosen: 'no-town',
    default: 'by-town',
    rules: [{ type: 'filter', ruleIndex: 0, branch: 'no-town', label: 'No town', matched: true, conditions: [{ key: 'town', op: 'eq', threshold: '', actualSummary: '""', result: true, redacted: false }] }],
  },
});
log.record(step('First sled', 'no-town#2'), { parent: 'is-there-a-town#1' });
log.close('ok');
const { entries } = sink;
// #region code
import {
  readRunEvidence, readStoredRecord,
} from 'foottrace';

// `entries` are the lines of a stored
// record. Its writer said `collects`, so
// its decisions are there.
const stored = readStoredRecord(entries);
const evidence = readRunEvidence(stored, 'night-1');

console.log(evidence.control('no-town#2'));

for (const one of evidence.decisions.rows) {
  const rule = one.evidence!.rules.find((r) => r.matched);
  console.log(one.chosen, '←', rule?.label);
}
// #endregion
export const answer = { title: 'What it prints', lines };
