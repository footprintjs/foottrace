/**
 * ownValues — which state keys a step was handed to EDIT, and which of them it changed.
 *
 * A read hands out a value to look at. `RecordFrame · own` hands out the step's own copy instead, so an
 * edit in place (`for (const item of items) item.done = true`) touches nobody else. Such an edit passes no
 * write. This ledger holds what each key was when it, or a place inside it, was first handed out. So the
 * difference can be found before the commit and staged like any other write.
 *
 * Only a comparison finds the change: nothing here watches the value. The entry is the whole key, however deep
 * the place that was handed out: what the step was not handed is still the same object, and costs no comparison.
 */
import type { CopiedFrom } from './equality.js';
import { relation } from './keyPaths.js';
import { hasFields } from './merge.js';
import { isContainer, nativeGet, nativeSet, ownChild, ownSpine } from './pathOps.js';
import type { BufferOp } from './staged.js';
import { deepEqual, normalisePath, pathSegments } from './utils.js';

type Path = readonly (string | number)[];

interface OwnKey {
  readonly path: Path;
  /** The committed value the step's own one began as. */
  readonly before: unknown;
  /** `before` is a ROOT value, and the step has its own address: there, state holds nothing under this key. */
  readonly inherited: boolean;
}

export class OwnValues {
  private readonly keys = new Map<string, OwnKey>();
  /** The inherited keys no write has touched: a read of one is still a read of the root. */
  private readonly fromRoot = new Set<string>();

  /** The step was handed the key at `path`, or a place inside it. The first call for a key counts. */
  hold(path: Path, before: unknown, inherited: boolean): void {
    const key = normalisePath([...path]);
    if (this.keys.has(key)) return;
    this.keys.set(key, { path, before, inherited });
    if (inherited) this.fromRoot.add(key);
  }

  /** Is the state key of `path`, its first `depth` names, a copy of a root value, with no write of the step on it? */
  isFromRoot(path: readonly string[], depth: number): boolean {
    return this.fromRoot.size > 0 && this.fromRoot.has(normalisePath(path.slice(0, depth)));
  }

  /** The step wrote at `path`. From then on the key there is its own. */
  wrote(path: string): void {
    for (const key of this.fromRoot) if (relation(path, key) !== undefined) this.fromRoot.delete(key);
  }

  /**
   * The keys whose value now differs from what it was. A write of the whole key already records what the step
   * reads back there, so such a key is left out. A write below it is not an edit in place: it is applied to
   * `before` first. Below an inherited key it counts, because the log holds nothing around it at the step's
   * own address: the whole value has to be staged.
   *
   * `originals` says what the parts that cannot be compared by content were copied from. A `Blob` the step put in is
   * the copy of none, so it is a change.
   */
  edited(ops: readonly BufferOp[], working: unknown, originals: CopiedFrom): Path[] {
    const out: Path[] = [];
    for (const [key, { path, before, inherited }] of this.keys) {
      const inside: string[] = [];
      let whole = false;
      for (const op of ops) {
        const sits = relation(op.path, key);
        if (sits === 'inside') inside.push(op.path.slice(key.length + 1));
        else if (sits !== undefined) whole = true;
      }
      if (whole) continue;
      const now = nativeGet(working, [...path]);
      const added = inherited && inside.length > 0;
      if (added || !deepEqual(withWrites(before, inside, now), now, originals)) out.push(path);
    }
    return out;
  }
}

/**
 * `before` with the step's own writes below it, each as the step reads it back. `before` is not edited. `undefined`
 * when a write has no place there: it goes below bytes or a `Date` that the step replaced in place.
 */
function withWrites(before: unknown, inside: readonly string[], now: unknown): unknown {
  if (inside.length === 0) return before;
  const box = { value: before };
  const owned = new WeakSet<object>([box]);
  for (const written of inside) {
    const path = ['value', ...pathSegments(written)];
    if (!hasPlace(box, path)) return undefined;
    ownSpine(box, path, owned);
    nativeSet(box, path, nativeGet({ value: now }, path));
  }
  return box.value;
}

function hasPlace(root: unknown, path: readonly string[]): boolean {
  let at = root;
  for (const name of path.slice(0, -1)) {
    at = ownChild(at, name);
    if (!isContainer(at)) return true; // nothing there: the write makes its own containers
    if (!hasFields(at)) return false;
  }
  return true;
}
