import { expect, it, vi } from 'vitest';
import {
  createCommitRecordGraph,
  createStoredCommitRecordGraph,
  deleteSqliteCommitIndex,
  explain,
  openSqliteCommitIndex,
  writeSqliteCommitIndex,
  type RecordScope,
} from '../../src/cause.js';
import { address, context, database, indexed, locator, log, output, point, request, row } from './sqlite-fixture.js';

it('seals committed names before waiting and never reads or saves operand values', async () => {
  const db = database(),
    commitLog = log();
  const unseen = vi.fn(() => {
    throw Error('private');
  });
  Object.defineProperty(commitLog[0], 'overwrite', { get: unseen });
  const scope = Object.defineProperty({ address, commitLog }, 'initialState', { get: unseen });
  const pending = writeSqliteCommitIndex(db, scope, 'r1');
  commitLog[3].trace[0].readKeys!.pop();
  const ref = await pending;
  expect(Object.isFrozen(ref.address.drillPath)).toBe(true);
  const host = openSqliteCommitIndex(db, JSON.parse(JSON.stringify(ref)), () => true);
  expect(unseen).not.toHaveBeenCalled();
  expect(JSON.stringify(db.prepare('SELECT body FROM foottrace_commit_pages_v1').all())).not.toMatch(
    /private|overwrite|updates/,
  );
  expect(await host.loadField(output, context())).toMatchObject({ readKeys: ['valid', 'value'] });
  expect(await host.loadWriter(request, context())).toMatchObject({ writer: { commitIdx: 2 } });
  expect(await host.loadWriter({ ...request, before: 2 }, context())).toMatchObject({ writer: { commitIdx: 0 } });
  expect(await host.loadWriter({ ...request, before: 0 }, context())).toMatchObject({ writer: null });
  await expect(host.loadWriter({ ...request, key: 'missing' }, context())).rejects.toMatchObject({
    code: 'unavailable',
  });
  const graph = createStoredCommitRecordGraph(host);
  const id = graph.nodeId(address, locator(3, 'answer'));
  const answer = await explain(graph, id, { includeBackward: true });
  expect(answer.backward?.edges.map((e) => e.to)).toEqual([
    graph.nodeId(address, locator(1, 'valid')),
    graph.nodeId(address, locator(2, 'value')),
  ]);
  expect(answer.rootCause).toBeUndefined();
  expect(answer.confidence).toBe('incomplete');
  await expect(graph.openScope(address, context())).rejects.toMatchObject({ code: 'not-collected' });
});

it('uses recorded stage reads only for an absent prefix, retaining untracked initial reads', async () => {
  const db = database();
  const scope = {
    address,
    commitLog: [row(0, 'x', []), row(1, 'y'), row(2, 'z', [])],
    reads: { 'step#1': ['x', 'initial'], 'step#2': ['x'] },
  };
  const ref = await writeSqliteCommitIndex(db, scope, 'r1');
  const host = openSqliteCommitIndex(db, ref, () => true),
    g = createStoredCommitRecordGraph(host);
  const coarse = await g.parents(g.nodeId(address, locator(1, 'y')), context());
  expect(coarse.edges.map((e) => e.attribution)).toEqual(['stage']);
  expect(coarse.gaps?.map((gap) => gap.code)).toContain('untracked-input');
  expect((await g.parents(g.nodeId(address, locator(2, 'z')), context())).edges).toEqual([]);
  expect(await host.loadWriter({ ...request, key: 'initial' }, context())).toMatchObject({ writer: null });
});

it.each(['nested', 'duplicate'])('keeps independent siblings and reports a verified %s ambiguity', async (kind) => {
  const commitLog = log();
  if (kind === 'nested') commitLog[2].trace[0].path = 'value\u001fchild';
  else commitLog[2].trace.push(commitLog[2].trace[0]);
  const { host, graph, id } = await indexed(commitLog);
  await expect(host.loadWriter(request, context())).rejects.toMatchObject({ code: 'ambiguous' });
  for (const g of [graph, createCommitRecordGraph({ address, commitLog })]) {
    const page = await g.parents(id, context());
    expect(page.edges.map((e) => e.nodeId)).toEqual([g.nodeId(address, locator(1, 'valid'))]);
    expect(page.complete).toBe(false);
    expect(page.gaps?.map((gap) => gap.code)).toContain('ambiguous');
  }
});

it('never accepts a refusal from another query as proof of an overlap', async () => {
  const commitLog = log();
  commitLog[2].trace[0].path = 'value\u001fnested';
  const { host, id } = await indexed(commitLog);
  const error = await Promise.resolve(host.loadWriter(request, context())).catch((e: unknown) => e);
  const graph = createStoredCommitRecordGraph({
    ...host,
    loadWriter: (q, c) => {
      if (q.key === 'value') throw error;
      return host.loadWriter(q, c);
    },
  });
  expect((await graph.parents(id, context())).edges).toEqual([]);
});

it('treats a masked latest writer as withheld even if its trace was removed', async () => {
  const commitLog = log();
  commitLog[2].trace = [];
  commitLog[2].redactedPaths = ['value'];
  const { graph, id, host } = await indexed(commitLog);
  expect(await graph.parents(id, context())).toMatchObject({
    edges: [],
    complete: false,
    gaps: [{ code: 'redacted' }],
  });
  await expect(host.loadWriter(request, context())).rejects.toMatchObject({ code: 'redacted' });
});

it('refuses missing logs, bad stamps, repeated first stages, exact inventories and budget exhaustion before publishing any page', async () => {
  const db = database(),
    scope = { address, commitLog: log() };
  const invalid = (extra: object = {}, options = {}) =>
    writeSqliteCommitIndex(db, { ...scope, ...extra } as RecordScope, 'r1', options);
  await expect(invalid({ commitLog: [] })).rejects.toMatchObject({ code: 'not-collected' });
  await expect(invalid({ commitLog: [row(2, 'x')] })).rejects.toMatchObject({ code: 'invalid-data' });
  await expect(
    invalid({ commitLog: [row(0, 'x'), { ...row(1, 'y'), runtimeStageId: 'step#0' }] }),
  ).rejects.toMatchObject({ code: 'ambiguous' });
  await expect(invalid({ readSources: {} })).rejects.toMatchObject({ code: 'unsupported' });
  await expect(invalid({}, { maxCommits: 2 })).rejects.toMatchObject({ code: 'node-limit' });
  await expect(invalid({}, { maxFields: 5 })).rejects.toMatchObject({ code: 'node-limit' });
  expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'foottrace_%'").all()).toEqual([]);
});

it('does not replace a live receipt and deletes only the exact immutable revision', async () => {
  const { db, ref, host } = await indexed();
  const make = () => writeSqliteCommitIndex(db, { address, commitLog: log() }, 'r1');
  await expect(make()).rejects.toMatchObject({ code: 'ambiguous' });
  for (const wrong of [
    { ...ref, commits: 1 },
    { ...ref, revision: 'r2' },
    { ...ref, address: { ...address, drillPath: [] } },
  ]) {
    expect(deleteSqliteCommitIndex(db, wrong)).toBe(false);
  }
  expect(deleteSqliteCommitIndex(db, ref)).toBe(true);
  expect(deleteSqliteCommitIndex(db, ref)).toBe(false);
  const fresh = await make();
  expect(fresh.digest).not.toBe(ref.digest);
  expect(deleteSqliteCommitIndex(db, ref)).toBe(false);
  await expect(host.loadWriter(request, context())).rejects.toMatchObject({ code: 'unavailable' });
  const other = openSqliteCommitIndex(db, fresh, () => true);
  expect(await other.loadWriter({ ...point, key: 'answer', before: fresh.commits }, context())).toMatchObject({
    writer: { commitIdx: 3 },
  });
});
