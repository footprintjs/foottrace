import { readerLimits } from '../../evidence/readerLimits.js';
import { rootOf } from '../../memory/keyPaths.js';
import { valueId } from '../../values/limits.js';
import type { CommitRequest, CommitScope, FieldRequest, WriterRequest } from '../commits/types.js';
import { addressKey, addressOf, recordName, recordOwn, RecordRefusal, recordRefusalCode } from '../recordValidation.js';
import type { CommitIndexRef } from './types.js';

function integer(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new RecordRefusal();
  return value;
}
export function receipt(input: CommitIndexRef): CommitIndexRef {
  const digest = recordOwn(input, 'digest');
  if (!valueId(digest)) throw new RecordRefusal();
  return Object.freeze({
    address: addressOf(recordOwn(input, 'address')),
    revision: recordName(recordOwn(input, 'revision')),
    commits: integer(recordOwn(input, 'commits'), 1, readerLimits.causeCommits.maximum),
    digest,
  });
}
export function scope(ref: CommitIndexRef, request: CommitScope) {
  if (
    addressKey(addressOf(recordOwn(request, 'address'))) !== addressKey(ref.address) ||
    recordOwn(request, 'revision') !== ref.revision
  )
    throw new RecordRefusal('stale');
  return { address: ref.address, revision: ref.revision };
}
function keyOf(request: unknown) {
  const key = recordName(recordOwn(request, 'key'), true);
  if (rootOf(key) !== key) throw new RecordRefusal('unsupported');
  return key;
}
export function commit(ref: CommitIndexRef, request: CommitRequest): CommitRequest {
  return Object.freeze({
    ...scope(ref, request),
    runtimeStageId: recordName(recordOwn(request, 'runtimeStageId')),
    commitIdx: integer(recordOwn(request, 'commitIdx'), 0, ref.commits - 1),
  });
}
export function field(ref: CommitIndexRef, request: FieldRequest): FieldRequest {
  return Object.freeze({ ...commit(ref, request), key: keyOf(request) });
}
export function writer(ref: CommitIndexRef, request: WriterRequest): WriterRequest {
  return Object.freeze({
    ...scope(ref, request),
    key: keyOf(request),
    before: integer(recordOwn(request, 'before'), 0, ref.commits),
  });
}
export function refused(error: unknown): never {
  throw new RecordRefusal(recordRefusalCode(error) ?? 'unavailable');
}
