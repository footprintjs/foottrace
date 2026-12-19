import type { LogAddress } from '../memory/eventPosition.js';
import type { GraphContext, NodeId } from './types.js';
import type {
  RecordIdentity,
  RecordLoadFailure,
  RecordNode,
  RecordScopeLoader,
  ResolvedRecordNode,
} from './recordTypes.js';
import { readKeysForStage } from './recordScope.js';
import { addressOf, recordName, recordOwn, RecordRefusal, recordRefusalCode } from './recordValidation.js';

/** Parse only the bounded identity encoding; payload fields never become graph addresses. */
export function readNodeIdentity(nodeId: string): RecordIdentity {
  if (typeof nodeId !== 'string' || nodeId.length > 2048 || !nodeId.startsWith('record:')) throw new RecordRefusal();
  let fields: unknown;
  try {
    fields = JSON.parse(nodeId.slice(7));
  } catch {
    throw new RecordRefusal();
  }
  const address = addressOf(recordOwn(fields, 'address')),
    runtimeStageId = recordName(recordOwn(fields, 'runtimeStageId')),
    commitIndex = recordOwn(fields, 'commitIdx'),
    key = recordOwn(fields, 'key'),
    read = recordOwn(fields, 'read'),
    derivationRow = recordOwn(fields, 'derivationRow');
  if (
    derivationRow !== undefined &&
    (typeof derivationRow !== 'number' ||
      !Number.isSafeInteger(derivationRow) ||
      derivationRow < 0 ||
      read !== undefined ||
      commitIndex === undefined ||
      key === undefined)
  )
    throw new RecordRefusal();
  if (commitIndex !== undefined && (!Number.isSafeInteger(commitIndex) || (commitIndex as number) < 0))
    throw new RecordRefusal();
  if ((read !== undefined && read !== true) || (read === true && key === undefined)) throw new RecordRefusal();
  return {
    address,
    runtimeStageId,
    ...(commitIndex === undefined ? {} : { commitIdx: commitIndex as number }),
    ...(key === undefined ? {} : { key: recordName(key, true) }),
    ...(derivationRow !== undefined ? { derivationRow } : {}),
    ...(read === true ? { read: true as const } : {}),
  };
}

/** Stable field order preserves existing address/execution/key IDs across storage and memory readers. */
export function nodeIdFor(addressInput: LogAddress, node: RecordNode, read?: true, derivationRow?: number): NodeId {
  try {
    const address = addressOf(addressInput),
      runtimeStageId = recordName(recordOwn(node, 'runtimeStageId')),
      commitIndex = recordOwn(node, 'commitIdx'),
      key = recordOwn(node, 'key');
    if (commitIndex !== undefined && (!Number.isSafeInteger(commitIndex) || (commitIndex as number) < 0))
      throw new RecordRefusal();
    const nodeId =
      'record:' +
      JSON.stringify({
        address,
        runtimeStageId,
        ...(commitIndex === undefined ? {} : { commitIdx: commitIndex }),
        ...(key === undefined ? {} : { key: recordName(key, true) }),
        ...(read ? { read: true } : {}),
        ...(derivationRow !== undefined ? { derivationRow } : {}),
      });
    return nodeId.length <= 2048 ? nodeId : 'record:invalid';
  } catch {
    return 'record:invalid';
  }
}

/** An admitted ID must also match captured evidence before it can introduce a dependency. */
export async function resolveRecordNode(
  nodeId: NodeId,
  context: GraphContext,
  loader: RecordScopeLoader,
): Promise<ResolvedRecordNode | RecordLoadFailure> {
  try {
    const identity = readNodeIdentity(nodeId),
      scope = await loader.loadScope(identity.address, context);
    // A failed scope load has a page reason, separate from a missing node in an admitted scope.
    if ('failure' in scope) return { ...scope, scopeLoadFailed: true };
    const commitIndex =
      identity.commitIdx ?? scope.log.findIndex((bundle) => bundle.runtimeStageId === identity.runtimeStageId);
    if (
      commitIndex < 0 ||
      commitIndex >= scope.log.length ||
      scope.log[commitIndex].runtimeStageId !== identity.runtimeStageId
    )
      throw new RecordRefusal();
    // A qualified read is a captured fact, never a caller-supplied request to invent a dependency.
    if (
      identity.read &&
      (identity.key === undefined || !readKeysForStage(scope, identity.runtimeStageId).includes(identity.key))
    )
      throw new RecordRefusal();
    if (
      identity.derivationRow !== undefined &&
      scope.derivations?.outputs.get(commitIndex)?.get(identity.key!)?.row !== identity.derivationRow
    )
      throw new RecordRefusal();
    return { scope, identity, commitIndex };
  } catch (error) {
    return { failure: recordRefusalCode(error) ?? 'invalid-data' };
  }
}
