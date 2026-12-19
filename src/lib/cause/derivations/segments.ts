import type { CommitBundle } from '../../memory/types.js';
import type { LogAddress } from '../../memory/eventPosition.js';
import { prepareReadSources, type PreparedReadSources } from '../recordSources.js';
import {
  addressKey,
  addressOf,
  recordName,
  recordOwn,
  recordList,
  spend,
  RecordRefusal,
  recordRefusalCode,
} from '../recordValidation.js';

/** A resumed leg can only extend the exact previous cut. A mounted child is one local log. */
export function segmentSources(
  raw: unknown,
  address: LogAddress,
  log: CommitBundle[],
  base: unknown,
  budget: { left: number },
): PreparedReadSources {
  const observations: PreparedReadSources['observations'][number][] = [];
  const owners = new Set<string>();
  const byOwner = new Map<string, typeof observations>(),
    byCommit = new Map<number, typeof observations>();
  const gaps = new Set<PreparedReadSources['gaps'][number]>();
  try {
    const legs = recordList(recordOwn(raw, 'legs'), 8);
    const resumed = legs.length > 1;
    if (!legs.length || resumed === Boolean(address.drillPath.length)) throw new RecordRefusal('scope-boundary');
    const seen = new Set<string>();
    let cut = 0;
    for (const [i, leg] of legs.entries()) {
      const runId = recordName(recordOwn(leg, 'runId')),
        owner = recordOwn(leg, 'ownership');
      const commits = recordOwn(leg, 'commits'),
        to = recordOwn(commits, 'to');
      const interval = recordOwn(owner, 'commits'),
        status = recordOwn(leg, 'status');
      if (
        recordOwn(leg, 'version') !== 2 ||
        recordOwn(leg, 'persistence') !== 'memory-only' ||
        status !== 'captured' ||
        recordOwn(recordOwn(leg, 'record'), 'status') !== 'captured' ||
        recordOwn(recordOwn(leg, 'record'), 'segment') !== i + 1 ||
        recordList(recordOwn(leg, 'limitations'), 0).length !== 0 ||
        recordList(recordOwn(owner, 'limitations'), 0).length !== 0 ||
        recordOwn(owner, 'version') !== 1 ||
        recordOwn(owner, 'status') !== 'captured' ||
        recordOwn(owner, 'segment') !== i + 1 ||
        recordOwn(owner, 'runId') !== runId ||
        seen.has(runId) ||
        (i === 0 && runId !== address.logRunId) ||
        addressKey(addressOf(recordOwn(owner, 'logAddress'))) !== addressKey(address) ||
        recordOwn(commits, 'from') !== cut ||
        recordOwn(interval, 'from') !== cut ||
        recordOwn(interval, 'to') !== to ||
        typeof to !== 'number' ||
        !Number.isSafeInteger(to) ||
        to <= cut ||
        to > log.length
      )
        throw new RecordRefusal();
      seen.add(runId);
      if (i === legs.length - 1) {
        if (to !== log.length || runId !== recordOwn(raw, 'runId')) throw new RecordRefusal();
        if (resumed) {
          const tail = recordOwn(raw, 'tail');
          if (recordOwn(tail, 'from') !== cut || recordOwn(tail, 'to') !== to) throw new RecordRefusal();
        }
      }
      spend(budget, 16);
      const part = prepareReadSources(
        { record: recordOwn(leg, 'record'), executions: recordOwn(owner, 'executions') },
        address,
        log,
        base,
        budget,
        { from: cut, to, segment: i + 1 },
      )!;
      if (part.gaps.length) throw new RecordRefusal(part.gaps[0]);
      for (const id of part.owners) owners.add(id);
      for (const gap of part.gaps) gaps.add(gap);
      for (const [id, reads] of part.byOwner) byOwner.set(id, reads.slice());
      for (const [idx, reads] of part.byCommit) {
        const list = byCommit.get(idx) ?? [];
        for (const read of reads) list.push(read);
        byCommit.set(idx, list);
      }
      for (const read of part.observations) observations.push(read);
      cut = to;
    }
    return { observations, owners, byOwner, byCommit, gaps: [...gaps] };
  } catch (error) {
    return {
      observations: [],
      owners: new Set(),
      byOwner: new Map(),
      byCommit: new Map(),
      gaps: [recordRefusalCode(error) ?? 'invalid-data'],
    };
  }
}
