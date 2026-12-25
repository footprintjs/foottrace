/**
 * Two real runs, saved as plain data: an evening on a screen (written by HACI Footprint), and the flow of the night
 * after it (written by footprintjs). The pages ask both with this repository's foottrace.
 * records/README.md says how the two were made.
 */
import { causalChain, controlDepsFromMap, findLastWriter, formatForwardSlice, formatSlice, forwardSliceForKey, keysReadFromMap, sliceForKey, stateAt, type CausalNode, type CommitBundle } from 'foottrace';
import { normaliseStateKey } from 'foottrace/paths';
import eveningFile from '../../records/evening.json';
import nightFile from '../../records/night.json';

export interface Saved {
  readonly record: { readonly initialState: Record<string, unknown>; readonly commitLog: CommitBundle[] };
  readonly reads: Record<string, string[]>;
  /** Who acted. Only the evening has it: HACI Footprint keeps it beside the record. */
  readonly who?: Record<string, string>;
  /** Which decision led to a step. Only the night has it. */
  readonly controlDeps?: Record<string, { deciderId: string; label?: string }>;
}
export const evening = eveningFile as unknown as Saved;
export const night = nightFile as unknown as Saved;

/** Why a value is what it is: the steps on the way back, the newest first, and the text that foottrace makes of it. */
export function why({ record, reads, controlDeps }: Saved, key: string): { ids: string[]; text: string } {
  const slice = sliceForKey(record.commitLog, key, keysReadFromMap(reads), controlDeps ? { controlDeps: controlDepsFromMap(controlDeps) } : {});
  const ids = new Set<string>();
  const walk = (node: CausalNode): void => {
    if (ids.has(node.runtimeStageId)) return;
    ids.add(node.runtimeStageId);
    node.parents.forEach(walk);
  };
  if (slice.root) walk(slice.root);
  return { ids: [...ids], text: formatSlice(slice) };
}
/** Who used a value after it was written, as foottrace says it. */
export const onward = ({ record, reads }: Saved, key: string): string => formatForwardSlice(forwardSliceForKey(record.commitLog, key, keysReadFromMap(reads)));
/** The state after step `n`. */
export const after = ({ record }: Saved, n: number): Record<string, unknown> => stateAt(record, n).state as Record<string, unknown>;
/** Which step wrote a value last, up to step `n`. Without an answer, it is still what the record began with. */
export function writer({ record }: Saved, path: readonly string[], n: number): number | undefined {
  const by = findLastWriter(record.commitLog, normaliseStateKey(path), n + 1);
  return by && record.commitLog.indexOf(by);
}
/** What led to step `n`: the steps behind it, each with the value that was read or the answer that was given there. */
export const led = ({ record, reads, controlDeps }: Saved, n: number): CausalNode =>
  causalChain(record.commitLog, record.commitLog[n]!.runtimeStageId, (id) => reads[id] ?? [], controlDeps ? { controlDeps: controlDepsFromMap(controlDeps) } : {})!;
