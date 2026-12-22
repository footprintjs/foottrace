// The night: a flow. The chart says which step can come next, and the engine writes the record.
import { decide, flowChart, FlowChartExecutor } from 'footprintjs';
import { controlDepRecorder } from 'footprintjs/trace';

// #region flow
export const chart = flowChart('Take the list', (scope) => {
  scope.book = { ...scope.$getArgs().list };
}, 'take-list')
  .addFunction('Find the town', (scope) => {
    scope.town = scope.book.Mia;
  }, 'find-town')
  .addDeciderFunction('Is there a town?', (scope) => decide(scope, [
    { when: { town: { eq: '' } }, then: 'no-town', label: 'No town' },
  ], { branch: 'by-town', label: 'There is a town' }), 'is-there-a-town')
    .addFunctionBranch('by-town', 'Sled of that town', (scope) => {
      scope.sled = scope.town;
    })
    .addFunctionBranch('no-town', 'First sled', (scope) => {
      scope.sled = 'North';
    })
    .end()
  .addFunction('Load the sled', (scope) => {
    scope.loaded = `parcel 4: ${scope.sled}`;
  }, 'load')
  .build();
// #endregion

// #region run
// Two things are off unless you ask for them:
// each write names what its step had read before,
// and each decision is kept with its words.
export async function night(list) {
  const executor = new FlowChartExecutor(chart, { writeProvenance: 'reads-prefix' });
  const decisions = controlDepRecorder();
  executor.attachFlowRecorder(decisions);
  await executor.run({ input: { list } });
  return { ...executor.getSnapshot(), controlDeps: decisions.toSnapshot().data.controlDeps };
}
// #endregion
