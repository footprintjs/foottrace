import { DatabaseSync } from 'node:sqlite';
import { afterEach } from 'vitest';
import { createStoredCommitRecordGraph, openSqliteCommitIndex, writeSqliteCommitIndex } from '../../src/cause.js';

const databases = new Set<DatabaseSync>();
afterEach(() => {
  for (const db of databases) db.close();
  databases.clear();
});

export function database() {
  const db = new DatabaseSync(':memory:');
  databases.add(db);
  return db;
}

export const address = { logRunId: 'run', drillPath: ['child'] };
export const context = () => ({ signal: new AbortController().signal });
export const locator = (commitIdx: number, key: string) => ({ runtimeStageId: 'step#' + commitIdx, commitIdx, key });
export const point = { address, revision: 'r1' };
export const output = { ...point, ...locator(3, 'answer') };
export const request = { ...point, key: 'value', before: 3 };
export function row(idx: number, path: string, readKeys?: string[]) {
  return {
    idx,
    stageId: 'step',
    runtimeStageId: 'step#' + idx,
    trace: [{ path, verb: 'set', readKeys }],
    redactedPaths: [] as string[],
    overwrite: { [path]: 'private-operand' },
    updates: {},
  };
}
export function log() {
  return [row(0, 'value', []), row(1, 'valid', []), row(2, 'value', []), row(3, 'answer', ['valid', 'value'])];
}
export async function indexed(commitLog: unknown[] = log()) {
  const db = database();
  const ref = await writeSqliteCommitIndex(db, { address, commitLog }, 'r1');
  const host = openSqliteCommitIndex(db, ref, () => true);
  const graph = createStoredCommitRecordGraph(host);
  const id = graph.nodeId(address, locator(3, 'answer'));
  return { db, ref, host, graph, id };
}
