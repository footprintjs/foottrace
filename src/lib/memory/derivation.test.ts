import { describe, expect, it, vi } from 'vitest';
import { decodeDerivation } from './derivation.js';

const left = { key: 'queuedMs', segment: 1, ordinal: 1, value: 805 };
const right = { literal: true, value: 750 };
const good = { version: 1, op: 'gt', left, right, outcome: 'evaluated' };

describe('derivation admission', () => {
  it.each(['gt', 'gte', 'lt', 'lte'])('decodes an inert %s condition with a literal', (op) => {
    const input = { ...good, op };
    const decoded = decodeDerivation(input);
    expect(decoded).toStrictEqual(input);
    expect(decoded?.left).not.toBe(left);
    expect(decoded?.right).not.toBe(right);
    expect(Object.isFrozen(decoded?.right)).toBe(true);
    expect(Object.isFrozen(decoded)).toBe(true);
  });
  it('accepts unknown with no values and no source references', () => {
    const rule = { ...good, left: { key: 'a.b' }, right: { key: 'run\u001fx' }, outcome: 'unknown', reason: 'invalid' };
    expect(decodeDerivation(rule)).toEqual(rule);
  });
  it.each([
    null,
    [],
    3,
    new Date(),
    Object.create(good),
    { ...good, version: 2 },
    { ...good, op: 'gle' },
    { ...good, value: true },
    { ...good, left: right },
    { ...good, right: { ...left, ...right } },
    { ...good, right: { literal: 1 } },
    { ...good, right: { ...right, segment: 1 } },
    { ...good, left: { ...left, ordinal: 0 } },
    { ...good, left: { key: 'x', segment: 1 } },
    { ...good, left: { ...left, value: NaN } },
    { ...good, right: { literal: true, value: Infinity } },
    { ...good, right: { ...right, value: undefined } },
    { ...good, left: { key: 'x'.repeat(1025) } },
    { ...good, outcome: 'unknown' },
    { ...good, outcome: 'unknown', reason: 'exception' },
    { ...good, reason: 'missing' },
    { ...good, right: { key: 'x', value: 1, reason: 'string' } },
    { ...good, [Symbol()]: true },
  ])('refuses malformed data %#', (raw) => {
    expect(decodeDerivation(raw)).toBeUndefined();
  });
  it('never calls accessors, toJSON or valueOf and refuses a failed descriptor read', () => {
    const access = vi.fn(() => 1);
    const member = Object.defineProperty({ ...left }, 'value', { get: access });
    for (const raw of [
      { ...good, left: member },
      { ...good, left: { ...left, value: { valueOf: access, toJSON: access } } },
      new Proxy(good, {
        getOwnPropertyDescriptor() {
          throw Error('private');
        },
      }),
    ])
      expect(decodeDerivation(raw)).toBeUndefined();
    expect(access).not.toHaveBeenCalled();
  });
});
