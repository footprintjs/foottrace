import type { LogAddress } from '../../memory/eventPosition.js';
import { queryMemo } from '../queryMemo.js';
import { readNodeIdentity } from '../recordIdentity.js';
import type {
  CaptureAwareRecordGraph,
  RecordCauseGraph,
  RecordScope,
  RecordScopeLoader,
  ResolvedRecordGraphOptions,
} from '../recordTypes.js';
import { addressKey, addressOf, recordList, recordOwn } from '../recordValidation.js';
import type { GraphContext, NodeId } from '../types.js';
import { createCommitRecordGraph } from './graph.js';

/**
 * An incomplete snapshot may have a useful backward slice even when its
 * values exceed the scope budget. Attempt ordinary admission once per query.
 * The fallback cannot establish a root, supply coverage or serve source links.
 */
export function partialCommitReads(
  graph: CaptureAwareRecordGraph,
  loader: RecordScopeLoader,
  scopes: readonly RecordScope[],
  limits: ResolvedRecordGraphOptions,
): CaptureAwareRecordGraph {
  const owner = {};
  async function choose(address: LogAddress, context: GraphContext): Promise<RecordCauseGraph> {
    const loaded = await loader.loadScope(address, context);
    if (!('failure' in loaded) || loaded.failure !== 'node-limit' || context.signal.aborted) return graph;
    // Only a single exact, unprivileged legacy snapshot is eligible. Failures
    // from a stored host, mixed scopes or producer policies never enter here.
    const [scope] = recordList(scopes, 1);
    if (
      !scope ||
      addressKey(addressOf(recordOwn(scope, 'address'))) !== addressKey(address) ||
      recordOwn(scope, 'complete') !== false ||
      ['initialState', 'readSources', 'subflows', 'sourceLinks', 'capture', 'captureWitness'].some(
        (key) => recordOwn(scope, key) !== undefined,
      )
    )
      return graph;
    return createCommitRecordGraph(scope as RecordScope, limits);
  }
  function select(address: LogAddress, context: GraphContext): Promise<RecordCauseGraph> {
    const create = () => choose(address, context).catch(() => graph);
    return queryMemo(context)?.remember(owner, addressKey(address), create) ?? create();
  }
  function forNode(id: NodeId, context: GraphContext) {
    try {
      return select(readNodeIdentity(id).address, context);
    } catch {
      return graph;
    }
  }
  return Object.freeze({
    ...graph,
    async openScope(input: LogAddress, context: GraphContext) {
      const address = addressOf(input);
      return (await select(address, context)).openScope(address, context);
    },
    async parents(id: NodeId, context: GraphContext) {
      return (await forNode(id, context)).parents(id, context);
    },
    async children(id: NodeId, context: GraphContext) {
      return (await forNode(id, context)).children(id, context);
    },
    async gaps(id: NodeId, context: GraphContext) {
      const selected = await forNode(id, context);
      const gaps = await selected.gaps(id, context);
      return selected === graph ? gaps : [...gaps, { code: 'node-limit' as const, evidence: [] }];
    },
    async attention(id: NodeId, context: GraphContext) {
      return (await forNode(id, context)).attention(id, context);
    },
  });
}
