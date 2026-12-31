import { describe, expect, it } from 'vitest';
import { findLastWriter, findLastWriterWithBasis, findReadSources, stateAt } from '../../index.js';
import type { CommitBundle } from './types.js';

function set(i: number): CommitBundle {
  return {
    stage: 's',
    stageId: 's',
    runtimeStageId: 's#' + i,
    idx: i,
    trace: [{ verb: 'set', path: 'ok' }],
    overwrite: { ok: i },
    updates: {},
    redactedPaths: [],
  };
}
describe('writer admission checks every trace path before indexing', () => {
  for (const [label, bad] of Object.entries({
    nil: { verb: 'set', path: null },
    missing: { verb: 'set' },
    number: { verb: 'merge', path: 4 },
    list: { verb: 'set', path: ['ok'] },
    nullRow: null,
  })) {
    it('rejects the whole step with ' + label + ' and recovers at a later write', () => {
      const log: CommitBundle[] = JSON.parse(
        JSON.stringify([set(0), { ...set(1), trace: [...set(1).trace, bad] }, set(2)]),
      );
      for (const frozen of [false, true]) {
        if (frozen) {
          for (const b of log) {
            for (const row of b.trace) Object.freeze(row);
            Object.freeze(b.trace);
            Object.freeze(b.redactedPaths);
            Object.freeze(b.overwrite);
            Object.freeze(b.updates);
            Object.freeze(b);
          }
          Object.freeze(log);
        }
        expect(stateAt({ commitLog: log }, 1).state).toEqual({ ok: 0 });
        for (const opts of [
          undefined,
          { initialState: {} },
          { source: 'saved' },
          { source: 'saved', initialState: {} },
        ] as const) {
          expect(findLastWriter(log, 'ok', 1, opts)).toBe(log[0]);
          expect(findLastWriter(log, 'ok', 2, opts)).toBeUndefined();
          expect(findLastWriterWithBasis(log, 'ok', 2, opts)).toEqual({ basis: ['log-gap'] });
          expect(findReadSources(log, 2, 'ok', opts).before).toBe(-1);
          expect(findLastWriterWithBasis(log, 'ok', 3, opts)).toEqual({ writer: log[2], basis: [] });
        }
      }
    });
  }
});
