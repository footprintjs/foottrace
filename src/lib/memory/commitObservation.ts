import type { CommitStamp } from './recordCommit.js';

export type CommitLanding = { readonly kind: 'landed'; readonly generation: symbol } | { readonly kind: 'unlanded' };

export interface CommitObservation {
  /** Run this observation's one native commit. Native errors escape unchanged. */
  commit(stampOf: () => CommitStamp): void;
  /** Consume a settled outcome. An early take keeps the handle armed or running. */
  take(): CommitLanding | undefined;
  /** Release the observation, even during a commit, without cancelling the write. */
  dispose(): void;
}

export interface CommitAttempt {
  phase: 'armed' | 'running' | 'settled' | 'disposed';
  owner: object | undefined;
  generation?: symbol;
}

type ObservedCommit = (stampOf: () => CommitStamp, attempt: CommitAttempt) => void;

export function observeFrameCommit(owner: object, commit: ObservedCommit): CommitObservation {
  const attempt: CommitAttempt = { phase: 'armed', owner };
  let invoke: ObservedCommit | undefined = commit;

  function dispose(): void {
    attempt.phase = 'disposed';
    attempt.owner = undefined;
    attempt.generation = undefined;
    invoke = undefined;
  }

  return {
    commit(stampOf) {
      if (attempt.phase !== 'armed' || !invoke) throw new TypeError('Commit observation is not armed');
      // Preparation and stamp evaluation can both re-enter this handle.
      attempt.phase = 'running';
      try {
        invoke(stampOf, attempt);
      } finally {
        invoke = undefined;
        attempt.owner = undefined;
        if (attempt.phase === 'running') attempt.phase = 'settled';
      }
    },
    take() {
      if (attempt.phase !== 'settled') return undefined;
      const { generation } = attempt;
      dispose();
      return generation === undefined ? { kind: 'unlanded' } : { kind: 'landed', generation };
    },
    dispose,
  };
}

export function markCommitLanding(attempt: CommitAttempt, owner: object): void {
  if (attempt.phase === 'running' && attempt.owner === owner && attempt.generation === undefined) {
    attempt.generation = Symbol('live generation');
  }
}
