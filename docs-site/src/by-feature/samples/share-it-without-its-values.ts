import { night, paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import {
  readTraceMetadata, traceMetadata,
} from 'foottrace/metadata';

// Only the names of `night`, a saved run.
const commits = night.commitLog.map((commit, commitIndex) => ({
  stage: commit.stage,
  stageId: commit.stageId,
  runtimeStageId: commit.runtimeStageId,
  trace: commit.trace.map((row, traceIndex) => ({
    path: row.path,
    // No list kept is not "read nothing".
    ...(row.readKeys && { reads: {
      kind: 'per-write', keys: row.readKeys,
      before: { commitIndex, traceIndex },
    } }),
  })),
}));
const scope = { sourceId: 'night', runId: '1', invocationId: '1' };
const names = readTraceMetadata({
  scope, commits, addressBasis: 'projection-local',
});

const from = await traceMetadata(names, {
  scope, key: 'loaded',
  before: { commitIndex: 5, traceIndex: 0 },
});
for (const { stage, path } of from.nodes) console.log(stage, '→', path);
console.log('complete:', from.complete, from.gaps);
// #endregion
export const answer = { title: 'What it prints', lines };
