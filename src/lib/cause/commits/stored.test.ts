import type { CommitRequest, FieldProvenance } from './types.js';
import { describe, expect, it, vi } from 'vitest';
import { createStoredCommitRecordGraph, explain, type StoredCommitHost } from '../../../cause.js';

const address = { logRunId: 'run', drillPath: ['child'] };
const position = (commitIdx: number) => ({ commitIdx, runtimeStageId: 's#' + commitIdx });
const ctx = () => ({ signal: new AbortController().signal });
const header = (request: CommitRequest, hidden = false) => {
  const key = request.commitIdx === 0 ? 'input' : 'result';
  const bundle = {
    ...position(request.commitIdx),
    stageId: 's',
    idx: request.commitIdx,
    trace: [
      { path: key, verb: 'set' },
      { path: 'other', verb: 'set' },
    ],
    redactedPaths: hidden ? [key] : [],
  };
  return { ...request, firstCommitIdx: request.commitIdx, bundle };
};
function fixture(overrides: Partial<StoredCommitHost> = {}, limits = {}) {
  const reads: string[] = [];
  const host: StoredCommitHost = {
    revision: 'r1',
    permit(req) {
      expect(Object.isFrozen(req)).toBe(true);
      expect(req.address).toEqual(address);
      return true;
    },
    loadCommit(req) {
      reads.push('commit:' + req.commitIdx);
      return header(req);
    },
    loadField(req) {
      reads.push('field:' + req.commitIdx + ':' + req.key);
      return { ...req, readKeys: req.key === 'result' ? ['input'] : [] };
    },
    loadWriter(req) {
      reads.push('writer:' + req.before + ':' + req.key);
      return { ...req, writer: position(0) };
    },
    loadStage() {
      throw new Error('unneeded stage load');
    },
    listCommits() {
      throw new Error('unneeded scope load');
    },
    ...overrides,
  };
  const graph = createStoredCommitRecordGraph(host, { maxCommits: 4096, ...limits });
  const id = graph.nodeId(address, { ...position(4095), key: 'result' });
  const seed = graph.nodeId(address, { ...position(0), key: 'input' });
  return { graph, reads, id, seed };
}

describe('addressed commit and field storage', () => {
  it('loads only the two named commits, one writer and two selected fields in a 4096-position run', async () => {
    const { graph, id, seed, reads } = fixture();
    const result = await explain(graph, id, { includeBackward: true });
    expect(reads).toEqual(['commit:4095', 'field:4095:result', 'writer:4095:input', 'commit:0', 'field:0:input']);
    expect(result.backward).toMatchObject({
      nodes: [id, seed],
      confidence: 'incomplete',
      edges: [{ from: id, to: seed, attribution: 'per-write', evidence: ['commit:0'] }],
    });
    expect(result.impact.confidence).toBe('incomplete');
    expect(result.rootCause).toBeUndefined();
  });

  it('uses explicit discovery only when requested and gates every discovered identity', async () => {
    const { graph } = fixture({
      listCommits: (q) => ({ ...q, positions: [position(0), position(1)] }),
      permit: (q) => !('commitIdx' in q) || q.commitIdx === 0,
    });
    await expect(graph.openScope(address, ctx())).rejects.toMatchObject({ code: 'not-permitted' });
    const absent = fixture({ listCommits: undefined });
    await expect(absent.graph.openScope(address, ctx())).rejects.toMatchObject({ code: 'not-collected' });
  });

  it('checks the address-only grant before any specific permission or load', async () => {
    const policy = vi.fn<StoredCommitHost['permit']>((q) => 'commitIdx' in q || 'key' in q);
    const { graph, id, reads } = fixture({ permit: policy });
    const page = await graph.parents(id, ctx());
    expect(page).toMatchObject({ edges: [], complete: false, gaps: [{ code: 'not-permitted' }] });
    expect(policy).toHaveBeenCalledOnce();
    expect(policy.mock.calls[0][0]).toEqual({ address, revision: 'r1' });
    expect(reads).toEqual([]);
  });

  it('stops before projecting a field if only the owning scope was revoked while waiting', async () => {
    let scope = true;
    const { graph, id, reads } = fixture({
      permit: (q) => scope || 'commitIdx' in q || 'key' in q,
      async loadField(q) {
        await Promise.resolve();
        scope = false;
        return { ...q, readKeys: ['input'] };
      },
    });
    const page = await graph.parents(id, ctx());
    expect(page).toMatchObject({ edges: [], complete: false, gaps: [{ code: 'not-permitted' }] });
    expect(reads).toEqual(['commit:4095']);
  });

  it('checks the enclosing scope last before returning each adjacency', async () => {
    const grants: string[] = [];
    const { graph, id } = fixture({
      permit(q) {
        grants.push('key' in q ? 'field' : 'commitIdx' in q ? 'commit' : 'scope');
        return true;
      },
    });
    expect((await graph.parents(id, ctx())).edges).toHaveLength(1);
    expect(grants.at(-1)).toBe('scope');
    let calls = 0;
    const denied = fixture({ permit: () => ++calls !== grants.length });
    expect(await denied.graph.parents(denied.id, ctx())).toMatchObject({
      edges: [],
      gaps: [{ code: 'not-permitted' }],
    });
  });

  it('checks authorization before loading and again after a pending field resolves', async () => {
    let grant = false;
    const field = vi.fn<StoredCommitHost['loadField']>(async (q) => {
      await Promise.resolve();
      grant = false;
      return { ...q, readKeys: ['input'] };
    });
    const { graph, id, reads } = fixture({ permit: () => grant, loadField: field });
    expect(await graph.parents(id, ctx())).toEqual({
      complete: false,
      edges: [],
      gaps: [{ code: 'not-permitted', evidence: [] }],
    });
    expect(reads).toEqual([]);
    grant = true;
    const page = await graph.parents(id, ctx());
    expect(page.edges).toEqual([]);
    expect(page.gaps?.[0].code).toBe('not-permitted');
    expect(reads).toEqual(['commit:4095']);
    expect(field).toHaveBeenCalledOnce();
  });

  it('withholds the full page when a resolved dependency is denied or a prior grant expires', async () => {
    for (const moment of ['prior', 'dependency']) {
      let valid = true;
      const { graph, id, reads } = fixture({
        permit: (q) =>
          moment === 'dependency'
            ? !('key' in q && 'commitIdx' in q && q.commitIdx === 0)
            : !('key' in q && q.key === 'result') || valid,
        loadWriter: (q) => {
          valid = false;
          return { ...q, writer: position(0) };
        },
      });
      const page = await graph.parents(id, ctx());
      expect(page.edges).toEqual([]);
      expect(page.gaps?.[0].code).toBe('not-permitted');
      if (moment === 'dependency') expect(reads).not.toContain('commit:0');
    }
  });

  const malformed: [string, Partial<StoredCommitHost>, string][] = [
    ['stale revision', { loadField: (q) => ({ ...q, revision: 'r2', readKeys: ['input'] }) }, 'stale'],
    [
      'wrong address',
      { loadWriter: (q) => ({ ...q, address: { ...address, drillPath: [] }, writer: position(0) }) },
      'invalid-data',
    ],
    ['wrong key', { loadField: (q) => ({ ...q, key: 'other', readKeys: ['input'] }) }, 'invalid-data'],
    ['wrong stage', { loadCommit: (q) => ({ ...header(q), runtimeStageId: 'other' }) }, 'invalid-data'],
    ['future writer', { loadWriter: (q) => ({ ...q, writer: position(q.before) }) }, 'invalid-data'],
    ['wrong cut', { loadWriter: (q) => ({ ...q, before: q.before - 1, writer: position(0) }) }, 'invalid-data'],
    ['redacted writer', { loadCommit: (q) => header(q, q.commitIdx === 0) }, 'redacted'],
    ['redacted target', { loadCommit: (q) => header(q, true) }, 'redacted'],
    ['malformed read', { loadField: (q) => ({ ...q, readKeys: ['\u0000'] }) }, 'invalid-data'],
    [
      'opaque error',
      {
        loadWriter: () => {
          throw new Error('do not include this');
        },
      },
      'unavailable',
    ],
    ['excess reads', { loadField: (q) => ({ ...q, readKeys: Array(129).fill('input') }) }, 'node-limit'],
  ];
  it.each(malformed)('rejects %s without returning an inferred source', async (_, change, code) => {
    const { graph, id } = fixture(change);
    expect(await graph.parents(id, ctx())).toEqual({ complete: false, edges: [], gaps: [{ code, evidence: [] }] });
  });

  it('rejects one execution with two claimed first positions before disclosing an edge', async () => {
    const { graph, id } = fixture({
      loadWriter: (q) => ({ ...q, writer: { commitIdx: 0, runtimeStageId: 's#4095' } }),
      loadCommit: (q) => {
        const page = header(q);
        return { ...page, bundle: { ...page.bundle, runtimeStageId: q.runtimeStageId } };
      },
    });
    const page = await graph.parents(id, ctx());
    expect(page).toEqual({ complete: false, edges: [], gaps: [{ code: 'ambiguous', evidence: [] }] });
  });

  it('bounds the field budget and checks cancellation before any storage operation', async () => {
    const { graph, id, reads } = fixture({}, { maxFields: 4 });
    const c = new AbortController();
    c.abort();
    expect((await graph.parents(id, c)).gaps?.[0].code).toBe('cancelled');
    expect(reads).toEqual([]);
    expect((await graph.parents(id, ctx())).gaps?.[0].code).toBe('node-limit');
    expect(reads).toEqual(['commit:4095']);
  });

  it('keeps an uncooperative load charged and ignores its late completion', async () => {
    let finish!: () => void, signal!: AbortSignal;
    const { graph, id, reads } = fixture(
      {
        loadField: (q, c) => {
          signal = c.signal;
          return new Promise<FieldProvenance>((resolve) => {
            finish = () => resolve({ ...q, readKeys: ['input'] });
          });
        },
      },
      { maxScopes: 1, loadTimeoutMs: 25 },
    );
    expect((await graph.parents(id, ctx())).gaps?.[0].code).toBe('timeout');
    expect(signal.aborted).toBe(true);
    expect((await graph.parents(id, ctx())).gaps?.[0].code).toBe('node-limit');
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reads).toEqual(['commit:4095']);
  });
});
