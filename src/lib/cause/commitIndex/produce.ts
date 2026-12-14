import { rootOf } from '../../memory/keyPaths.js';
import { utf8Bytes } from '../../owned-json/utf8.js';
import { RUN_EVIDENCE_LIMITS } from '../../run-evidence/kinds.js';
import { exactRow } from '../commits/header.js';
import { snapshotHost } from '../commits/snapshot.js';
import type { RecordScope, ResolvedRecordGraphOptions } from '../recordTypes.js';
import {
  addressOf,
  names,
  recordName,
  recordOwn,
  RecordRefusal,
  recordRefusalCode,
  spend,
} from '../recordValidation.js';
import { PAGE_BYTES, PAGE_LIMIT, TOTAL_BYTES, type Page } from './types.js';

interface Write {
  position: number;
  runtimeStageId?: string;
  refusal?: 'ambiguous' | 'redacted';
}

/** Capture admitted names and stamps before the first await. Replay operands, initial state
 * and source links never enter the index. The native snapshot adapter owns header admission. */
export function produce(scope: RecordScope, revision: string, limits: ResolvedRecordGraphOptions) {
  const address = addressOf(recordOwn(scope, 'address'));
  const budget = { left: limits.maxFields };
  const source = snapshotHost(scope, limits, budget, address);
  const { positions } = source.listCommits({ address, revision });
  if (!positions.length) throw new RecordRefusal('not-collected');
  const writers = new Map<string, Write[]>(),
    entries: Page[] = [];
  let bytes = 0;
  const add = (kind: Page['kind'], key: string, position: number, data: unknown) => {
    spend(budget, 1);
    const body = JSON.stringify(data),
      size = utf8Bytes(body);
    bytes += size + utf8Bytes(JSON.stringify(key));
    if (size > PAGE_BYTES || bytes > TOTAL_BYTES || entries.length >= PAGE_LIMIT) throw new RecordRefusal('node-limit');
    entries.push({ kind, key, position, body });
  };
  const history = (key: string) => {
    let rows = writers.get(key);
    if (!rows) {
      rows = [{ position: -1 }];
      writers.set(key, rows);
    }
    return rows;
  };
  const reads = (raw: unknown, maximum: number) => {
    if (raw === undefined) return undefined;
    const keys = names(raw, maximum, true);
    spend(budget, keys.length);
    for (const key of keys) if (key === rootOf(key)) history(key);
    return keys;
  };
  for (const { commitIdx, runtimeStageId } of positions) {
    const request = { address, revision, commitIdx, runtimeStageId };
    const { bundle, firstCommitIdx } = source.loadCommit(request);
    const hidden = bundle.redactedPaths.length > 0;
    const { overwrite: _overwrite, updates: _updates, ...header } = bundle;
    add('header', '', commitIdx, hidden ? { refusal: 'redacted' } : { bundle: header, firstCommitIdx });
    if (!hidden && firstCommitIdx === commitIdx) {
      add('stage', '', commitIdx, {
        runtimeStageId,
        reads: reads(source.loadStage(request).reads, RUN_EVIDENCE_LIMITS.reads),
      });
    }
    const roots = new Set([...bundle.trace.map((row) => row.path), ...bundle.redactedPaths].map(rootOf));
    for (const key of roots) {
      recordName(key, true);
      let refusal: Write['refusal'] = hidden ? 'redacted' : undefined;
      if (!refusal) {
        try {
          exactRow(bundle, key);
        } catch (error) {
          if (recordRefusalCode(error) !== 'ambiguous') throw error;
          refusal = 'ambiguous';
        }
      }
      history(key).push({ position: commitIdx, runtimeStageId, refusal });
      if (!refusal) {
        const { readKeys } = source.loadField({ ...request, key });
        add('field', key, commitIdx, { runtimeStageId, readKeys: reads(readKeys, 128) });
      }
    }
  }
  // Every interval ends at the next write, including hidden and ambiguous ones.
  // Removing a page can therefore never extend the validity of an earlier writer.
  for (const [key, rows] of writers) {
    rows.forEach(({ position, runtimeStageId, refusal }, i) =>
      add('writer', key, position, {
        through: rows[i + 1]?.position ?? positions.length,
        ...(refusal === 'redacted' ? { refusal } : { runtimeStageId, refusal }),
      }),
    );
  }
  return { ref: { address, revision, commits: positions.length }, entries };
}
