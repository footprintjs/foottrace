import {
  addressKey,
  addressOf,
  projectLoaded,
  recordOwn,
  RecordRefusal,
  spend,
  type RecordBudget,
} from '../recordValidation.js';
import type { GraphContext, MaybePromise } from '../types.js';
import type { CommitAccess, CommitScope, StoredCommitHost } from './types.js';

/** Keep a host's unfinished work charged even if the caller stops waiting. */
export function boundedLoads(maximum: number, timeoutMs: number) {
  let active = 0;
  return async <T>(context: GraphContext, work: (context: GraphContext, check: () => void) => Promise<T>) => {
    if (context.signal.aborted) throw new RecordRefusal('cancelled');
    if (active >= maximum) throw new RecordRefusal('node-limit');
    const controller = new AbortController();
    const deadline = performance.now() + timeoutMs;
    const check = () => {
      if (context.signal.aborted) throw new RecordRefusal('cancelled');
      if (controller.signal.aborted || performance.now() >= deadline) throw new RecordRefusal('timeout');
    };
    const cancel = () => controller.abort();
    const stopped = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        'abort',
        () => reject(new RecordRefusal(context.signal.aborted ? 'cancelled' : 'timeout')),
        { once: true },
      );
    });
    const timer = setTimeout(cancel, timeoutMs);
    context.signal.addEventListener('abort', cancel, { once: true });
    try {
      active++;
      const pending = work(Object.freeze({ signal: controller.signal }), check).finally(() => {
        active--;
      });
      const result = await Promise.race([pending, stopped]);
      check();
      return result;
    } finally {
      clearTimeout(timer);
      context.signal.removeEventListener('abort', cancel);
    }
  };
}

/** Recheck every permit before use and before returning evidence across an await. */
export function commitLoader(
  host: StoredCommitHost,
  scope: CommitScope,
  context: GraphContext,
  check: () => void,
  budget: RecordBudget,
) {
  const permits: CommitAccess[] = [];
  const authorize = (request: CommitAccess) => {
    check();
    if (recordOwn(host, 'revision') !== request.revision) throw new RecordRefusal('stale');
    if (host.permit(request, context) !== true) throw new RecordRefusal('not-permitted');
    check();
  };
  // Keep the enclosing grant independent of the first addressed field. Both
  // must stay live even when a page is served from the query-local cache.
  authorize(scope);
  const verify = (request: CommitAccess) => {
    authorize(scope);
    if (request !== scope) authorize(request);
  };
  const permit = (request: CommitAccess) => {
    if (permits.length) verify(permits[0]);
    verify(Object.freeze(request));
    permits.push(request);
  };
  return {
    permit,
    finish() {
      for (const request of permits) verify(request);
      authorize(scope);
    },
    async read<T, R>(request: CommitAccess, load: () => MaybePromise<T>, project: (value: T) => R): Promise<R> {
      spend(budget, 1);
      permit(request);
      const answer = await projectLoaded(load, (value) => {
        verify(permits[0]);
        verify(request);
        if (addressKey(addressOf(recordOwn(value, 'address'))) !== addressKey(request.address))
          throw new RecordRefusal();
        if (recordOwn(value, 'revision') !== request.revision) throw new RecordRefusal('stale');
        for (const key of ['commitIdx', 'runtimeStageId', 'key', 'before']) {
          if (recordOwn(value, key) !== recordOwn(request, key)) throw new RecordRefusal();
        }
        return project(value);
      });
      verify(request);
      return answer;
    },
  };
}
export type CommitLoader = ReturnType<typeof commitLoader>;
