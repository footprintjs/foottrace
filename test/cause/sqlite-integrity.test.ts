import { expect, it, vi } from 'vitest';
import {
  createStoredCommitRecordGraph,
  deleteSqliteCommitIndex,
  openSqliteCommitIndex,
  writeSqliteCommitIndex,
  type SqliteCommitDatabase,
} from '../../src/cause.js';
import { address, context, indexed, log, output, request } from './sqlite-fixture.js';

const pages = 'foottrace_commit_pages_v1';

it.each([
  ['DELETE FROM ' + pages + " WHERE pos=2 AND kind='writer'", 'stale'],
  ['DELETE FROM ' + pages + " WHERE pos=2 AND kind='header'", 'unavailable'],
  ['DELETE FROM ' + pages + " WHERE pos=3 AND kind='field'", 'unavailable'],
  ['UPDATE ' + pages + " SET body='{}' WHERE pos=2 AND kind='writer'", 'stale'],
  ['UPDATE ' + pages + " SET body='{}' WHERE pos=3 AND kind='field'", 'stale'],
  ['UPDATE ' + pages + " SET body='{}' WHERE pos=2 AND kind='header'", 'stale'],
  ['UPDATE ' + pages + " SET proof='[]' WHERE pos=3 AND kind='field'", 'stale'],
  ['UPDATE ' + pages + " SET body=zeroblob(1048577) WHERE pos=2 AND kind='writer'", 'invalid-data'],
  ['UPDATE ' + pages + " SET proof=zeroblob(2049) WHERE pos=2 AND kind='writer'", 'invalid-data'],
  ["UPDATE foottrace_commit_revisions_v1 SET nonce='replacement'", 'stale'],
] as const)('fails closed on %s without returning earlier writers or checked siblings', async (statement, code) => {
  const { db, graph, id } = await indexed();
  db.exec(statement);
  expect(await graph.parents(id, context())).toMatchObject({ edges: [], complete: false, gaps: [{ code }] });
});

it('never silently extends a proof of absence after a writer page disappears', async () => {
  const { db, host } = await indexed();
  db.exec('DELETE FROM ' + pages + " WHERE pos>=0 AND kind='writer'");
  await expect(host.loadWriter(request, context())).rejects.toMatchObject({ code: 'stale' });
  expect(await host.loadWriter({ ...request, before: 0 }, context())).toMatchObject({ writer: null });
});

it('never substitutes a page issued for a different revision even with matching coordinates', async () => {
  const { db, host } = await indexed();
  await writeSqliteCommitIndex(db, { address, commitLog: log() }, 'r2');
  db.exec(`UPDATE ${pages} SET proof=(SELECT proof FROM ${pages}
    WHERE scope LIKE '%r2%' AND kind='writer' AND pos=2)
    WHERE scope LIKE '%r1%' AND kind='writer' AND pos=2`);
  // Identical data can share a proof tree. Pair it with the other nonce to
  // test a complete forged revision rather than an identical leaf.
  db.exec(`UPDATE foottrace_commit_revisions_v1 SET nonce=(SELECT nonce FROM foottrace_commit_revisions_v1
    WHERE scope LIKE '%r2%') WHERE scope LIKE '%r1%'`);
  await expect(host.loadWriter(request, context())).rejects.toMatchObject({ code: 'stale' });
});

it('stops before SQL on ungranted names, stale coordinates, cancelled or malformed requests', async () => {
  const { ref } = await indexed();
  const prepare = vi.fn(() => {
    throw Error('storage detail');
  });
  const sql: SqliteCommitDatabase = { prepare, exec: prepare };
  const policy = vi.fn(() => true),
    host = openSqliteCommitIndex(sql, ref, policy);
  expect(prepare).not.toHaveBeenCalled();
  for (const wrong of [
    { revision: 'r2' },
    { address: { ...address, drillPath: [] } },
    { address: { ...address, logRunId: 'other' } },
  ]) {
    await expect(host.loadField({ ...output, ...wrong }, context())).rejects.toMatchObject({ code: 'stale' });
  }
  for (const before of [-1, ref.commits + 1, NaN, 0.5]) {
    await expect(host.loadWriter({ ...request, before }, context())).rejects.toMatchObject({ code: 'invalid-data' });
  }
  const getter = vi.fn();
  await expect(
    host.loadField(Object.defineProperty({ ...output }, 'key', { get: getter }), context()),
  ).rejects.toMatchObject({ code: 'invalid-data' });
  expect(getter).not.toHaveBeenCalled();
  await expect(host.loadField(output, { signal: AbortSignal.abort() })).rejects.toMatchObject({ code: 'cancelled' });
  expect(policy).not.toHaveBeenCalled();
  policy.mockReturnValue(false);
  await expect(host.loadField(output, context())).rejects.toMatchObject({ code: 'not-permitted' });
  expect(prepare).not.toHaveBeenCalled();
  policy.mockReturnValue(true);
  await expect(host.loadField(output, context())).rejects.toMatchObject({
    code: 'unavailable',
    message: 'cause: record unavailable',
  });
});

it.each(['revoke', 'cancel', 'delete'] as const)('checks %s during membership verification', async (action) => {
  const { db, ref } = await indexed();
  const controller = new AbortController();
  let granted = true;
  const host = openSqliteCommitIndex(db, ref, () => granted);
  const pending = host.loadField(output, { signal: controller.signal });
  if (action === 'revoke') granted = false;
  if (action === 'cancel') controller.abort();
  if (action === 'delete') expect(deleteSqliteCommitIndex(db, ref)).toBe(true);
  await expect(pending).rejects.toMatchObject({
    code: { revoke: 'not-permitted', cancel: 'cancelled', delete: 'unavailable' }[action],
  });
});

it('rechecks the selected latest field and commit without substituting a readable predecessor', async () => {
  const { db, ref, id } = await indexed();
  for (const kind of ['commit', 'field']) {
    const host = openSqliteCommitIndex(
      db,
      ref,
      (q) => !('commitIdx' in q && q.commitIdx === 2 && 'key' in q === (kind === 'field')),
    );
    await expect(host.loadWriter(request, context())).rejects.toMatchObject({ code: 'not-permitted' });
    const g = createStoredCommitRecordGraph(host);
    expect(await g.parents(id, context())).toMatchObject({ edges: [], gaps: [{ code: 'not-permitted' }] });
  }
});

it('rolls back failed page writes without touching an enclosing host transaction', async () => {
  const { db, host } = await indexed();
  db.exec(`CREATE TRIGGER fail_one BEFORE INSERT ON ${pages}
    WHEN NEW.pos=2 BEGIN SELECT RAISE(ABORT, 'private note'); END;
    BEGIN; CREATE TABLE pending_recording (id INTEGER); INSERT INTO pending_recording VALUES (1);`);
  await expect(writeSqliteCommitIndex(db, { address, commitLog: log() }, 'r2')).rejects.toMatchObject({
    code: 'unavailable',
    message: 'cause: record unavailable',
  });
  expect(db.prepare("SELECT * FROM foottrace_commit_revisions_v1 WHERE scope LIKE '%r2%'").all()).toEqual([]);
  expect(db.prepare('SELECT * FROM ' + pages + " WHERE scope LIKE '%r2%'").all()).toEqual([]);
  expect(db.prepare('SELECT id FROM pending_recording').get()).toMatchObject({ id: 1 });
  db.exec('ROLLBACK');
  expect(await host.loadWriter(request, context())).toMatchObject({ writer: { commitIdx: 2 } });
});
