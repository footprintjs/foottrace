import { paper } from '../printed.ts';
const { lines, console } = paper();
import { EventLog, RecordFrame, SharedMemory } from 'foottrace/write';

const heap = new SharedMemory(undefined, {});
const log = new EventLog(heap.getState());
function step(stage: string, stageId: string, reads: string[], key: string, make: (values: number[]) => number) {
  const frame = new RecordFrame(heap, log);
  frame.useEncoding({ commitValues: 'full', writeProvenance: 'reads-prefix' });
  const values = reads.map((one) => frame.readTracked([], one) as number);
  frame.write(frame.at([], key), make(values), 'set');
  frame.commit(() => ({ stage, stageId, runtimeStageId: `${stageId}#${log.length}` }));
  frame.release();
}
step('Read the price', 'price', [], 'price', () => -40);
step('Add the tax', 'tax', ['price'], 'sum', ([price]) => price! * 1.2);
step('Write the bill', 'bill', ['sum'], 'total', ([sum]) => sum! + 5);
const commitLog = log.list();
// #region code
import { createRecordGraph, explain } from 'foottrace/cause';

// `commitLog` is the record of three
// steps: price → tax → bill. Your own
// check found that the price is below
// zero.
const address = { logRunId: 'bill-7', drillPath: [] };
const graph = createRecordGraph([{
  address, commitLog, complete: true, controlDeps: {},
  attention: { 'price#0': [{
    kind: 'error', reason: 'BUSINESS_RULE_MATCHED',
    evidence: ['rule:price-above-zero'],
  }] },
}]);

const total = graph.nodeId(address, {
  runtimeStageId: 'bill#2', commitIdx: 2, key: 'total',
});
const found = await explain(graph, total);
console.log('cause:', found.rootCause);
console.log('steps on the way:', found.path.length);
console.log(found.confidence, found.gaps);
// #endregion
export const answer = { title: 'What it prints', lines };
