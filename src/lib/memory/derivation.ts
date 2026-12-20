import { recordName } from '../evidence/recordData.js';

/** Absolute, canonical state path. Coordinates are local to this commit's native log. */
export interface DerivationKey {
  readonly key: string;
  readonly segment?: number;
  readonly ordinal?: number;
  /** Served detail only. Absence neither implies zero nor authorizes a lookup. */
  readonly value?: number;
}

export type DerivationOperand = DerivationKey | { readonly literal: true; readonly value?: number };

/** One numeric rule. Its changed or unchanged assignment carries the boolean or null result. */
export interface Derivation {
  readonly version: 1;
  readonly op: 'gt' | 'gte' | 'lt' | 'lte';
  readonly left: DerivationKey;
  readonly right: DerivationOperand;
  readonly outcome: 'evaluated' | 'unknown';
  readonly reason?: 'missing' | 'invalid';
}

const ruleFields = ['version', 'op', 'left', 'right', 'outcome', 'reason'];
const inputFields = ['key', 'literal', 'segment', 'ordinal', 'value'];
const invalid = () => new TypeError('invalid derivation');

/** Copy only the closed, shallow wire shape. Never evaluate an accessor or walk a nested input. */
function fields(raw: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw invalid();
  const proto = Object.getPrototypeOf(raw);
  if (proto !== null && proto !== Object.prototype) throw invalid();
  const keys = Reflect.ownKeys(raw);
  if (keys.length > allowed.length) throw invalid();
  const copy = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    if (typeof key !== 'string' || !allowed.includes(key)) throw invalid();
    const field = Object.getOwnPropertyDescriptor(raw, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value') || field.value === undefined) throw invalid();
    copy[key] = field.value;
  }
  return copy;
}

const positive = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0;

function operand(raw: unknown): DerivationOperand {
  const { key, literal, segment, ordinal, value } = fields(raw, inputFields);
  if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) throw invalid();
  const detail = value === undefined ? {} : { value };
  if (literal !== undefined) {
    if (literal !== true || key !== undefined || segment !== undefined || ordinal !== undefined) throw invalid();
    return Object.freeze({ literal: true, ...detail });
  }
  const path = recordName(key, true);
  if (segment === undefined && ordinal === undefined) return Object.freeze({ key: path, ...detail });
  if (!positive(segment) || !positive(ordinal)) throw invalid();
  return Object.freeze({ key: path, segment, ordinal, ...detail });
}

/** Structural validation only. The reader still binds the row to the winning write and admitted reads. */
export function decodeDerivation(raw: unknown): Derivation | undefined {
  try {
    const { version, op, left, right, outcome, reason } = fields(raw, ruleFields);
    if (version !== 1 || (op !== 'gt' && op !== 'gte' && op !== 'lt' && op !== 'lte')) return undefined;
    const first = operand(left);
    if (!('key' in first)) return undefined;
    const second = operand(right);
    if (outcome === 'evaluated' && reason === undefined)
      return Object.freeze({ version, op, left: first, right: second, outcome });
    if (outcome === 'unknown' && (reason === 'missing' || reason === 'invalid'))
      return Object.freeze({ version, op, left: first, right: second, outcome, reason });
    return undefined;
  } catch {
    return undefined;
  }
}

/** The writer owns the answer's shape. The reader checks the calculation against the retained inputs. */
export function forDerivedSet(value: boolean | null, descriptor: Derivation): Derivation | undefined {
  const proof = decodeDerivation(descriptor);
  if (!proof || (proof.outcome === 'unknown' ? value !== null : typeof value !== 'boolean')) return undefined;
  return proof;
}
