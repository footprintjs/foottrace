import { RUN_EVIDENCE_LIMITS } from '../../run-evidence/kinds.js';
import type { RecordIdentity, ResolvedRecordGraphOptions } from '../recordTypes.js';
import {
  names,
  recordList,
  recordName,
  recordOwn,
  recordRefusalCode,
  RecordRefusal,
  spend,
  type RecordBudget,
} from '../recordValidation.js';
import { uncertainPosition } from './ambiguity.js';
import { commitHeader, exactRow } from './header.js';
import type { CommitLoader } from './loader.js';
import type { CommitPosition, CommitRequest, CommitScope, FieldRequest, StoredCommitHost } from './types.js';

export interface CommitSession {
  host: StoredCommitHost;
  revision: string;
  limits: ResolvedRecordGraphOptions;
  budget: RecordBudget;
  headers: Map<number, AdmittedCommit>;
  executions: Map<string, AdmittedCommit>;
}
interface AdmittedCommit {
  request: CommitRequest;
  bundle: ReturnType<typeof commitHeader>;
  first: number;
}
function positionOf(raw: unknown, upper: number): CommitPosition {
  const at = recordOwn(raw, 'commitIdx');
  if (typeof at !== 'number' || !Number.isSafeInteger(at) || at < 0 || at >= upper) throw new RecordRefusal();
  return { commitIdx: at, runtimeStageId: recordName(recordOwn(raw, 'runtimeStageId')) };
}

export function commitPages(session: CommitSession, scope: CommitScope, loader: CommitLoader, signal: AbortSignal) {
  const { host, limits, budget, headers } = session;
  const context = Object.freeze({ signal });
  const readKeys = (raw: unknown, maximum: number) => {
    if (raw === undefined) return undefined;
    const keys = names(raw, maximum, true);
    spend(budget, keys.length);
    return keys;
  };
  const list = async () => {
    if (!host.listCommits) throw new RecordRefusal('not-collected');
    return loader.read(
      scope,
      () => host.listCommits!(scope, context),
      (page) => {
        const rows = recordList(recordOwn(page, 'positions'), limits.maxCommits);
        if (!rows.length) throw new RecordRefusal('not-collected');
        spend(budget, rows.length);
        return rows.map((row, i) => {
          const position = positionOf(row, rows.length);
          if (position.commitIdx !== i) throw new RecordRefusal();
          loader.permit({ ...scope, ...position });
          return position;
        });
      },
    );
  };
  const commit = async (position: CommitPosition): Promise<AdmittedCommit> => {
    const request = { ...scope, ...position };
    const { commitIdx } = request;
    if (commitIdx >= limits.maxCommits) throw new RecordRefusal('node-limit');
    const hit = headers.get(commitIdx);
    if (hit) {
      if (hit.request.runtimeStageId !== request.runtimeStageId) throw new RecordRefusal('ambiguous');
      loader.permit(request);
      return hit;
    }
    const result = await loader.read(
      request,
      () => host.loadCommit(request, context),
      (page) => {
        const first = recordOwn(page, 'firstCommitIdx');
        const bundle = commitHeader(recordOwn(page, 'bundle'), commitIdx, budget);
        if (
          bundle.runtimeStageId !== request.runtimeStageId ||
          typeof first !== 'number' ||
          !Number.isSafeInteger(first) ||
          first < 0 ||
          first > commitIdx ||
          (first === commitIdx) !== (bundle.phase === undefined)
        )
          throw new RecordRefusal();
        return { request, bundle, first };
      },
    );
    // The same execution can have continuations, but never two first
    // positions. Reject a conflicting index before exposing a parent.
    const known = session.executions.get(request.runtimeStageId);
    if (known && (result.first !== known.first || result.bundle.stageId !== known.bundle.stageId))
      throw new RecordRefusal('ambiguous');
    session.executions.set(request.runtimeStageId, result);
    headers.set(commitIdx, result);
    return result;
  };
  const field = async (entry: AdmittedCommit, key: string) => {
    exactRow(entry.bundle, key);
    const request: FieldRequest = { ...entry.request, key };
    return loader.read(
      request,
      () => host.loadField(request, context),
      (page) => readKeys(recordOwn(page, 'readKeys'), 128),
    );
  };
  return {
    list,
    async resolve(identity: RecordIdentity) {
      const { runtimeStageId, key } = identity;
      const commitIdx =
        identity.commitIdx ?? (await list()).find((p) => p.runtimeStageId === runtimeStageId)?.commitIdx;
      if (commitIdx === undefined || identity.read) throw new RecordRefusal();
      if (key !== undefined) loader.permit({ ...scope, runtimeStageId, commitIdx, key });
      const entry = await commit({ runtimeStageId, commitIdx });
      if (entry.bundle.redactedPaths.length) throw new RecordRefusal('redacted');
      const first = entry.first === commitIdx ? entry : await commit({ runtimeStageId, commitIdx: entry.first });
      if (first.first !== entry.first || first.bundle.stageId !== entry.bundle.stageId) throw new RecordRefusal();
      if (first.bundle.redactedPaths.length) throw new RecordRefusal('redacted');
      const prefix = key === undefined ? undefined : await field(entry, key);
      const stage =
        prefix === undefined && host.loadStage
          ? await loader.read(
              first.request,
              () => host.loadStage!(first.request, context),
              (page) => readKeys(recordOwn(page, 'reads'), RUN_EVIDENCE_LIMITS.reads),
            )
          : undefined;
      const reads = prefix ?? stage ?? [];
      // A stage-only question can draw on its own recorded prefixes even
      // when the stage-level channel is absent. Never do this for one field.
      if (key === undefined) {
        for (const row of entry.bundle.trace) reads.push(...((await field(entry, row.path)) ?? []));
      }
      return { entry, first, reads, precise: prefix !== undefined };
    },
    async writer(key: string, before: number) {
      if (before === 0) return undefined;
      const request = { ...scope, before, key };
      let uncertain = false;
      const position = await loader
        .read(
          request,
          () => host.loadWriter(request, context),
          (page) => {
            const row = recordOwn(page, 'writer');
            return row === null ? undefined : positionOf(row, before);
          },
        )
        .catch((error: unknown) => {
          uncertain = true;
          return uncertainPosition(error, request);
        });
      if (!position) return undefined;
      const target = { ...scope, ...position, key };
      loader.permit(target);
      const parent = await commit(position);
      if (parent.bundle.redactedPaths.length) throw new RecordRefusal('redacted');
      if (parent.first !== position.commitIdx) {
        const original = await commit({ commitIdx: parent.first, runtimeStageId: position.runtimeStageId });
        if (original.bundle.redactedPaths.length) throw new RecordRefusal('redacted');
      }
      // Only an overlap in the admitted header is a per-key gap. Denial, a stale
      // lookup, an invalid position or a host throwing 'ambiguous' still fail closed.
      try {
        exactRow(parent.bundle, key);
      } catch (error) {
        if (recordRefusalCode(error) === 'ambiguous') return 'ambiguous' as const;
        throw error;
      }
      if (uncertain) throw new RecordRefusal('stale');
      return target;
    },
  };
}
