import { readFromView, replacesValue } from '../../memory/builtOn.js';
import { rootOf } from '../../memory/keyPaths.js';
import { recordGapCollector } from '../recordCoverage.js';
import { nodeIdFor } from '../recordIdentity.js';
import type { RecordIdentity } from '../recordTypes.js';
import { RecordRefusal } from '../recordValidation.js';
import type { Adjacency, GraphEdge } from '../types.js';
import type { commitPages } from './pages.js';

/** With contiguous indices the native read window is [beganAt, sawUntil).
 * A writer within that interval is only possible. Do not pick one on this
 * partial path, which has neither read occurrences nor replay operands. */
export async function commitParents(
  pages: ReturnType<typeof commitPages>,
  identity: RecordIdentity,
  maximum: number,
): Promise<Adjacency> {
  const { entry, first, reads, precise } = await pages.resolve(identity);
  const { gaps, addGap } = recordGapCollector();
  addGap('not-collected');
  if (!precise && (identity.key !== undefined || reads.length)) addGap('conservative');
  if (first.bundle.untrackedSources?.length || entry.bundle.untrackedSources?.length) addGap('untracked-input');
  const edges = new Map<string, GraphEdge>();
  const add = async (key: string, start: number, end: number, attribution: GraphEdge['attribution']) => {
    if (edges.size >= maximum) return addGap('edge-limit');
    // Nested writes can depend on a container operand. This index never reconstructs values.
    if (rootOf(key) !== key) return addGap('unsupported');
    const writer = await pages.writer(key, end);
    if (writer === 'ambiguous') return addGap('ambiguous');
    if (!writer) return addGap('untracked-input');
    if (writer.commitIdx >= start) return addGap('ambiguous');
    const nodeId = nodeIdFor(writer.address, writer);
    if (nodeId === 'record:invalid') throw new RecordRefusal();
    if (!edges.has(nodeId))
      edges.set(nodeId, { nodeId, kind: 'data', attribution, evidence: ['commit:' + writer.commitIdx] });
  };
  const start = first.bundle.beganAt ?? first.request.commitIdx;
  const end = first.bundle.sawUntil ?? start;
  for (const key of new Set(reads)) {
    if (edges.size >= maximum) {
      addGap('edge-limit');
      break;
    }
    await add(key, start, end, precise ? 'per-write' : 'stage');
  }
  const { key } = identity;
  if (key !== undefined) {
    const at = entry.request.commitIdx;
    if (!replacesValue(entry.bundle, key)) await add(key, at, at, 'recorded-write');
    if (readFromView(entry.bundle, key)) {
      const view = entry.bundle.viewAt ?? at;
      await add(key, view, view, 'recorded-write');
    }
  }
  return { edges: [...edges.values()], complete: false, gaps };
}
