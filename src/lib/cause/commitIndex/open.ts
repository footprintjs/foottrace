import { uncertain } from '../commits/ambiguity.js';
import type { CommitAccess, StoredCommitHost } from '../commits/types.js';
import type { GraphContext } from '../types.js';
import { recordName, recordOwn, RecordRefusal } from '../recordValidation.js';
import { commit, field, receipt, refused, scope, writer } from './admit.js';
import { verify } from './proof.js';
import { lookup } from './sql.js';
import type { CommitIndexRef, Coordinate, SqliteCommitDatabase } from './types.js';

/** Open a single authorized recording revision. No SQL until a permitted point request. */
export function openSqliteCommitIndex(
  db: SqliteCommitDatabase,
  input: CommitIndexRef,
  permit: StoredCommitHost['permit'],
): StoredCommitHost {
  const ref = receipt(input);
  if (typeof permit !== 'function') throw new TypeError('cause: missing commit policy');
  async function read<T>(
    query: CommitAccess,
    context: GraphContext,
    coordinate: Coordinate,
    project: (body: unknown, at: number, check: (target: CommitAccess) => void) => T,
  ): Promise<T> {
    const allow = (target: CommitAccess) => {
      if (context.signal.aborted) throw new RecordRefusal('cancelled');
      if (permit(target, context) !== true) throw new RecordRefusal('not-permitted');
      if (context.signal.aborted) throw new RecordRefusal('cancelled');
    };
    const check = () => {
      allow(Object.freeze({ address: ref.address, revision: ref.revision }));
      if ('key' in query && 'commitIdx' in query) allow(commit(ref, query));
      allow(query);
    };
    try {
      check();
      const page = lookup(db, ref, coordinate);
      await verify(ref, page, check);
      check();
      const body: unknown = JSON.parse(page.body);
      const reason = recordOwn(body, 'refusal');
      if (reason === 'redacted') throw new RecordRefusal(reason);
      const answer = project(body, page.position, allow);
      check();
      // A delete or replacement while WebCrypto was pending retires the page.
      const now = lookup(db, ref, coordinate);
      if (
        page.position !== now.position ||
        page.nonce !== now.nonce ||
        page.body !== now.body ||
        page.proof !== now.proof
      )
        throw new RecordRefusal('stale');
      return answer;
    } catch (error) {
      return refused(error);
    }
  }
  const match = (data: unknown, id: string) => {
    if (recordOwn(data, 'runtimeStageId') !== id) throw new RecordRefusal('stale');
  };
  return Object.freeze({
    revision: ref.revision,
    permit(q, ctx) {
      scope(ref, q);
      return permit(q, ctx);
    },
    async loadCommit(raw, ctx) {
      const q = commit(ref, raw);
      return read(q, ctx, { kind: 'header', key: '', position: q.commitIdx }, (body) => {
        const bundle = recordOwn(body, 'bundle');
        match(bundle, q.runtimeStageId);
        return { ...q, bundle, firstCommitIdx: recordOwn(body, 'firstCommitIdx') as number };
      });
    },
    async loadStage(raw, ctx) {
      const q = commit(ref, raw);
      return read(q, ctx, { kind: 'stage', key: '', position: q.commitIdx }, (body) => {
        match(body, q.runtimeStageId);
        return { ...q, reads: recordOwn(body, 'reads') as string[] | undefined };
      });
    },
    async loadField(raw, ctx) {
      const q = field(ref, raw);
      return read(q, ctx, { kind: 'field', key: q.key, position: q.commitIdx }, (body) => {
        match(body, q.runtimeStageId);
        return { ...q, readKeys: recordOwn(body, 'readKeys') as string[] | undefined };
      });
    },
    async loadWriter(raw, ctx) {
      const q = writer(ref, raw);
      const found = await read(q, ctx, { kind: 'writer', key: q.key, position: q.before }, (body, at, allow) => {
        const through = recordOwn(body, 'through');
        if (typeof through !== 'number' || through < q.before) throw new RecordRefusal('stale');
        if (at === -1) return null;
        const runtimeStageId = recordName(recordOwn(body, 'runtimeStageId'));
        const position = { runtimeStageId, commitIdx: at };
        const target = { address: q.address, revision: q.revision, ...position };
        allow(Object.freeze(target));
        allow(Object.freeze({ ...target, key: q.key }));
        return { position, ambiguous: recordOwn(body, 'refusal') === 'ambiguous' };
      });
      if (found?.ambiguous) uncertain(raw, found.position);
      return { ...q, writer: found?.position ?? null };
    },
  } satisfies StoredCommitHost);
}
