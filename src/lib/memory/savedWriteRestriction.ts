import { recordList, recordOwn, spend } from '../evidence/recordData.js';
import type { CaptureInterval } from '../evidence/recordCapture/types.js';

/** A saved note may withhold evidence, but can never establish coverage. */
export interface WriteRestriction {
  readonly commits: CaptureInterval;
  readonly reason: 'redacted' | 'tracking-disabled';
}

export function savedWriteRestriction(
  recording: unknown,
  runId: string,
  size: number,
  budget: { left: number },
): WriteRestriction | undefined {
  const note = recordOwn(recording, 'capture');
  if (!note || typeof note !== 'object' || recordOwn(note, 'runId') !== runId) return undefined;
  const scope = recordOwn(note, 'scope');
  if (scope !== undefined && scope !== 'log') return undefined;
  const rawAddress = recordOwn(note, 'logAddress');
  if (!rawAddress || typeof rawAddress !== 'object' || recordOwn(rawAddress, 'logRunId') !== runId) return undefined;
  const path = recordOwn(rawAddress, 'drillPath');
  if (!Array.isArray(path) || recordOwn(path, 'length') !== 0) return undefined;
  const range = recordOwn(note, 'commits');
  if (!range || typeof range !== 'object') return undefined;
  const from = recordOwn(range, 'from'),
    to = recordOwn(range, 'to');
  if (
    typeof from !== 'number' ||
    typeof to !== 'number' ||
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    from >= to ||
    to > size
  )
    return undefined;
  const channels = recordOwn(note, 'channels');
  if (!channels || typeof channels !== 'object') return undefined;
  const writes = recordOwn(channels, 'writes');
  if (!writes || typeof writes !== 'object') return undefined;
  const reasons = recordOwn(writes, 'reasons');
  if (Array.isArray(reasons)) {
    const retained = recordList(reasons, budget.left);
    spend(budget, retained.length);
    if (retained.includes('redacted')) return { commits: { from, to }, reason: 'redacted' };
  }
  return recordOwn(writes, 'status') === 'disabled'
    ? { commits: { from, to }, reason: 'tracking-disabled' }
    : undefined;
}
