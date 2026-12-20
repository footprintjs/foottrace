import { DELIM, pathSegments } from '../record-paths/codec.js';
import { touchedFamilies, type Lossy } from './admission.js';
import type { Derivation } from './derivation.js';
import { hardWriteCovers } from './hardWriteCoverage.js';
import { isDeniedSegment } from './pathOps.js';
import type { Staged } from './staged.js';
import type { TraceEntry, UnchangedSet } from './types.js';

/** Hold the original scalar with its rule. Capturing a no-op never rereads state or the staged patch. */
export interface StagedDerivation {
  readonly derivation: Derivation;
  readonly result: boolean | null;
}
type Winners = ReadonlyMap<string, StagedDerivation>;

/** Protect each marked path, its containers and its descendants, but leave unmarked siblings eligible. */
function protectedPath(marks: ReadonlySet<string>): (path: string) => boolean {
  const containers = new Set<string>();
  for (const mark of marks) {
    for (let pos = mark.indexOf(DELIM); pos >= 0; pos = mark.indexOf(DELIM, pos + 1)) {
      containers.add(mark.slice(0, pos));
    }
  }
  return (path) => marks.size > 0 && (containers.has(path) || hardWriteCovers(marks, pathSegments(path)));
}

/**
 * Privacy follows a winning computation even when its operand was marked
 * after the read, or the marked write later nets to zero. Apply the marks
 * before filtering out empty rows. A transient winner map also serves the
 * no-prefix case, where no proof can be emitted. Follow dependent winners
 * once per output, regardless of staging order or cycles.
 */
export function hiddenDerivedOutputs(winners: Winners | undefined, marks: ReadonlySet<string>): readonly string[] {
  if (!winners?.size || !marks.size) return [];
  const affected = new Set<string>();
  const dependents = new Map<string, string[]>();
  const hidden = protectedPath(marks);
  function connect(input: string, output: string) {
    if (hidden(input)) affected.add(output);
    else if (winners?.has(input)) {
      const next = dependents.get(input);
      if (next) next.push(output);
      else dependents.set(input, [output]);
    }
  }
  for (const [path, { derivation: proof }] of winners) {
    if (hidden(path)) affected.add(path);
    connect(proof.left.key, path);
    if ('key' in proof.right) connect(proof.right.key, path);
  }
  for (const path of affected) {
    const next = dependents.get(path);
    if (next) for (const output of next) affected.add(output);
  }
  return [...affected];
}

/**
 * The staging map holds only the last proof of each path. Both encoders can emit
 * more than one row under a path, or none. Select from the admitted rows once,
 * before the sink sees them. A family that needed a fold repair, overlapping
 * writes, or a privacy mark cannot safely carry a scalar computation.
 */
export function attachDerivations(
  staged: Staged,
  winners: Winners | undefined,
  marks: ReadonlySet<string>,
  trace: TraceEntry[],
  lossy: Lossy | undefined,
  captureEvaluations: boolean,
): readonly UnchangedSet[] | null | undefined {
  const families = staged.needsFold ? touchedFamilies(staged.ops).families : undefined;
  const unsafe = (path: string) => (families && families.get(path)?.members.length !== 1) || lossy?.families.has(path);
  const seen = new Set<string>();
  for (let index = trace.length - 1; index >= 0; index--) {
    const row = trace[index];
    const { path } = row;
    if (seen.has(path)) continue;
    seen.add(path);
    const proof = winners?.get(path)?.derivation;
    if (!proof || row.verb !== 'set' || row.builtOnView || !row.readKeys || unsafe(path) || marks.has(path)) continue;
    // A full row may alias the original op. Keep transient staging metadata private.
    trace[index] = { ...row, derivation: proof };
  }
  if (!captureEvaluations) return undefined;

  // A path without an admitted change is eligible only at its last touch.
  // One unrepresentable winner invalidates coverage for the whole commit:
  // omitting just that winner could revive an obsolete explanation.
  const hidden = protectedPath(marks);
  const equal: UnchangedSet[] = [];
  for (let index = staged.ops.length - 1; index >= 0; index--) {
    const { path, verb, readKeys } = staged.ops[index];
    if (seen.has(path)) continue;
    seen.add(path);
    if (verb !== 'set' || !readKeys || unsafe(path) || hidden(path) || pathSegments(path).some(isDeniedSegment))
      return null;
    const winner = winners?.get(path);
    if (winner && readKeys.some(hidden)) return null;
    equal.push(winner ? { path, readKeys, ...winner } : { path, readKeys: [] });
  }
  return equal.reverse();
}
