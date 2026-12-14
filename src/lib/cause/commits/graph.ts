import type { LogAddress } from '../../memory/eventPosition.js';
import { queryMemo } from '../queryMemo.js';
import { gapForRecordFailure } from '../recordCoverage.js';
import { nodeIdFor, readNodeIdentity } from '../recordIdentity.js';
import { recordOptions } from '../recordScope.js';
import type {
  RecordCauseGraph,
  RecordGraphOptions,
  RecordNode,
  RecordScope,
  ResolvedRecordGraphOptions,
} from '../recordTypes.js';
import {
  addressKey,
  addressOf,
  recordName,
  recordOwn,
  recordRefusalCode,
  RecordRefusal,
  type RecordBudget,
} from '../recordValidation.js';
import type { Adjacency, GapCode, GraphContext, NodeId } from '../types.js';
import { boundedLoads, commitLoader } from './loader.js';
import { commitPages, type CommitSession } from './pages.js';
import { commitParents } from './parents.js';
import { snapshotHost } from './snapshot.js';
import type { StoredCommitHost } from './types.js';

function partial(code: GapCode): Adjacency {
  return { edges: [], complete: false, gaps: gapForRecordFailure(code) };
}

function commitGraph(
  source: (budget: RecordBudget, address: LogAddress) => StoredCommitHost,
  limits: ResolvedRecordGraphOptions,
): RecordCauseGraph {
  const owner = {},
    run = boundedLoads(limits.maxScopes, limits.loadTimeoutMs);
  const read = async <T>(
    address: LogAddress,
    context: GraphContext,
    project: (pages: ReturnType<typeof commitPages>) => Promise<T>,
  ) =>
    run(context, async (operation, check) => {
      const create = (): CommitSession => {
        const budget = { left: limits.maxFields };
        const host = source(budget, address);
        const revision = recordName(recordOwn(host, 'revision'));
        return { host, limits, budget, revision, headers: new Map(), executions: new Map() };
      };
      const session = queryMemo(context)?.remember(owner, addressKey(address), create) ?? create();
      const scope = Object.freeze({ address, revision: session.revision });
      const loader = commitLoader(session.host, scope, operation, check, session.budget);
      const result = await project(commitPages(session, scope, loader, operation.signal));
      loader.finish();
      return result;
    });
  return Object.freeze({
    nodeId: (address: LogAddress, node: RecordNode) => nodeIdFor(address, node),
    async openScope(input: LogAddress, context: GraphContext) {
      try {
        const address = addressOf(input);
        return await read(address, context, async (pages) =>
          (
            await pages.list()
          ).map((position) => {
            const nodeId = nodeIdFor(address, position);
            if (nodeId === 'record:invalid') throw new RecordRefusal();
            return nodeId;
          }),
        );
      } catch (error) {
        throw new RecordRefusal(recordRefusalCode(error) ?? 'unavailable');
      }
    },
    async parents(id: NodeId, context: GraphContext) {
      try {
        const identity = readNodeIdentity(id);
        if (id !== nodeIdFor(identity.address, identity, identity.read)) throw new RecordRefusal();
        return await read(identity.address, context, (pages) => commitParents(pages, identity, limits.maxEdges));
      } catch (error) {
        return partial(recordRefusalCode(error) ?? 'unavailable');
      }
    },
    // This port cannot rule out other consumers, marks, controls or source links.
    children: () => partial('not-collected'),
    gaps: () => gapForRecordFailure('not-collected'),
    attention: () => [],
  });
}

/** Read just backward commit evidence from a finished snapshot, always with incomplete coverage. */
export function createCommitRecordGraph(scope: RecordScope, options: RecordGraphOptions = {}): RecordCauseGraph {
  const limits = recordOptions(options);
  return commitGraph((budget, address) => snapshotHost(scope, limits, budget, address), limits);
}

/** Read backward evidence by immutable revision and exact coordinates. No whole log load. */
export function createStoredCommitRecordGraph(
  host: StoredCommitHost,
  options: RecordGraphOptions = {},
): RecordCauseGraph {
  const revision = recordName(recordOwn(host, 'revision'));
  return commitGraph(() => {
    if (recordOwn(host, 'revision') !== revision) throw new RecordRefusal('stale');
    return host;
  }, recordOptions(options));
}
