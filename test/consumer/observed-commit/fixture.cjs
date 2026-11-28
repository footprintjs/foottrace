const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const stamp = (stage) => ({ stage, stageId: stage, runtimeStageId: stage + '#0' });
const landed = (value) => {
  assert.equal(value?.kind, 'landed');
  assert.deepEqual(Reflect.ownKeys(value), ['kind', 'generation']);
  assert.equal(typeof value.generation, 'symbol');
  return value.generation;
};
const invalid = { name: 'TypeError', message: 'Commit observation is not armed' };
const before = { slots: 'before', count: 1 };
const after = { slots: 'after', count: 2 };

async function run() {
  const format = process.argv[2];
  const ordinaryOnly = process.argv[3] === 'ordinary';
  const { RecordFrame, SharedMemory, EventLog } =
    format === 'esm' ? await import('foottrace/write') : require('foottrace/write');
  function setup(encoding, log, seed = before) {
    const state = new SharedMemory(undefined, seed);
    const frame = new RecordFrame(state, log);
    frame.useEncoding({ commitValues: encoding, writeProvenance: 'off' });
    return { state, frame, log };
  }
  function pair(frame, values = after) {
    frame.write(['slots'], values.slots, 'set');
    frame.write(['count'], values.count, 'set');
  }
  function record(encoding, observed) {
    const entries = [];
    const losses = [];
    const loss = new Error('contained sink loss');
    const sink = {
      opened: (entry) => entries.push(['opened', entry]),
      commit(entry) {
        entries.push(['commit', entry]);
        if (entry.bundle.stage === 'write') throw loss;
      },
      closed: (entry) => entries.push(['closed', entry]),
      onFailure: ({ entry, error }) => losses.push([entry.kind, error === loss]),
    };
    const seed = { ...before, list: [1, 2] };
    const { state, frame, log } = setup(encoding, new EventLog(seed, {
      address: { logRunId: 'fixture', drillPath: [] }, sink,
    }), seed);
    const mirror = new SharedMemory(undefined, seed);
    frame.useMirror(mirror);
    const keys = Reflect.ownKeys(frame);
    function commit(name, didLand) {
      const stampOf = () => stamp(name);
      if (observed) {
        const handle = frame.observeCommit();
        try {
          assert.equal(handle.commit(stampOf), undefined);
          if (didLand) landed(handle.take());
          else assert.deepEqual(handle.take(), { kind: 'unlanded' });
        } finally {
          handle.dispose();
        }
      } else {
        assert.equal(frame.commit(stampOf), undefined);
      }
      frame.release();
    }
    frame.write(['slots'], { public: 'visible', secret: 'fixture-private' }, 'set', { fields: ['secret'] });
    frame.write(['count'], 2, 'set');
    frame.write(['list'], [1, 2, 3], 'set');
    commit('write', true);
    commit('empty', false);
    log.close('ok');
    assert.equal(state.getState().slots.secret, 'fixture-private');
    assert.deepEqual(state.getState().list, [1, 2, 3]);
    assert.deepEqual(mirror.getState().list, [1, 2, 3]);
    const write = log.list()[0];
    assert.equal(write.trace.find(({ path }) => path === 'list').verb, encoding === 'delta' ? 'append' : 'set');
    assert.deepEqual(write.overwrite.list, encoding === 'delta' ? [3] : [1, 2, 3]);
    assert.equal(log.sinkFailures, 1);
    assert.deepEqual(losses, [['commit', true]]);
    const wire = JSON.stringify({ entries, log: log.list(), mirror: mirror.getState(), losses });
    assert.equal(wire.includes('fixture-private'), false);
    assert.deepEqual(Reflect.ownKeys(frame), keys);
    return { wire, keys, state: state.getState() };
  }
  const table = [];
  for (const encoding of ['full', 'delta']) {
    const now = Date.now;
    Date.now = () => 73;
    try {
      const plain = record(encoding, false);
      if (!ordinaryOnly) assert.deepEqual(record(encoding, true), plain);
      table.push({ encoding, bytes: Buffer.byteLength(plain.wire),
        sha256: createHash('sha256').update(plain.wire).digest('hex'), keys: plain.keys });
    } finally {
      Date.now = now;
    }
    if (ordinaryOnly) continue;

    // The repeat occurs inside A's real stamp. Counting preparation as well as
    // stamps detects a native re-entry even if the repeated payload is empty.
    {
      const { frame, state, log } = setup(encoding, new EventLog(before));
      pair(frame);
      const buffer = frame.buffer;
      const prepare = buffer.commit.bind(buffer);
      let preparations = 0;
      let repeats = 0;
      buffer.commit = () => { preparations++; return prepare(); };
      const a = frame.observeCommit();
      assert.equal(a.take(), undefined);
      a.commit(() => {
        assert.equal(a.take(), undefined);
        const repeat = () => { repeats++; return stamp('repeat'); };
        assert.throws(() => a.commit(repeat), invalid);
        assert.equal(preparations, 1);
        assert.equal(repeats, 0);
        assert.deepEqual(state.getState(), before);
        return stamp('A');
      });
      landed(a.take());
      assert.equal(a.take(), undefined);
      assert.throws(() => a.commit(() => stamp('spent')), invalid);
      assert.deepEqual(log.list().map(({ stage }) => stage), ['A']);
      assert.deepEqual(state.getState(), after);
    }

    for (const outerThrows of [true, false]) {
      const { frame, state, log } = setup(encoding, new EventLog(before));
      pair(frame);
      const a = frame.observeCommit();
      const error = new RangeError('outer stamp');
      let innerGeneration;
      let innerRoot;
      const commit = () => a.commit(() => {
        pair(frame);
        const b = frame.observeCommit();
        b.commit(() => {
          assert.equal(a.take(), undefined);
          assert.equal(b.take(), undefined);
          return stamp('B');
        });
        innerRoot = state.getState();
        innerGeneration = landed(b.take());
        b.dispose();
        assert.equal(a.take(), undefined);
        if (outerThrows) throw error;
        return stamp('A');
      });
      if (outerThrows) {
        assert.throws(commit, (actual) => actual === error);
        assert.deepEqual(a.take(), { kind: 'unlanded' });
        assert.equal(state.getState(), innerRoot);
      } else {
        commit();
        assert.notEqual(landed(a.take()), innerGeneration);
        assert.notEqual(state.getState(), innerRoot);
      }
      assert.equal(a.take(), undefined);
      assert.deepEqual(state.getState(), after);
      assert.deepEqual(log.list().map(({ stage }) => stage), outerThrows ? ['B'] : ['B', 'A']);
    }

    {
      const { frame, state } = setup(encoding);
      const abandoned = frame.observeCommit();
      abandoned.dispose();
      abandoned.dispose();
      assert.throws(() => abandoned.commit(() => stamp('abandoned')), invalid);
      assert.equal(abandoned.take(), undefined);
      const disposed = frame.observeCommit();
      pair(frame);
      disposed.commit(() => {
        disposed.dispose();
        assert.equal(disposed.take(), undefined);
        return stamp('disposal is not cancellation');
      });
      assert.deepEqual(state.getState(), after);
      assert.equal(disposed.take(), undefined);
      assert.throws(() => disposed.commit(() => stamp('retired')), invalid);
      frame.release();
      const current = frame.observeCommit();
      pair(frame, before);
      current.commit(() => stamp('later'));
      landed(current.take());
      assert.equal(disposed.take(), undefined);
    }
    {
      const { frame, state } = setup(encoding);
      const error = new Error('payload preparation failure');
      const handle = frame.observeCommit();
      const prior = state.getState();
      pair(frame);
      frame.buffer.commit = () => { throw error; };
      let stamps = 0;
      assert.throws(() => handle.commit(() => { stamps++; return stamp('never'); }), (actual) => actual === error);
      assert.equal(stamps, 0);
      assert.equal(state.getState(), prior);
      assert.deepEqual(handle.take(), { kind: 'unlanded' });
    }
    {
      const { frame, state } = setup(encoding);
      const mirror = new SharedMemory(undefined, before);
      const error = new Error('post-swap mirror failure without a log');
      mirror.applyPatch = () => { throw error; };
      frame.useMirror(mirror);
      pair(frame);
      const handle = frame.observeCommit();
      assert.throws(() => handle.commit(() => stamp('mirror failure')), (actual) => actual === error);
      assert.deepEqual(state.getState(), after);
      assert.deepEqual(mirror.getState(), before);
      landed(handle.take());
      assert.equal(handle.take(), undefined);
    }
    {
      const { frame, state } = setup(encoding);
      const error = new Error('selected stamp failed');
      const unrelated = new SharedMemory(undefined, before);
      const handle = frame.observeCommit();
      pair(frame);
      assert.throws(() => handle.commit(() => {
        state.setValue([], [], 'count', 9);
        unrelated.setValue([], [], 'count', 7);
        throw error;
      }), (actual) => actual === error);
      assert.deepEqual(handle.take(), { kind: 'unlanded' });
      assert.equal(state.getState().count, 9);
      assert.equal(unrelated.getState().count, 7);
    }
    {
      const log = new EventLog(before);
      const { frame, state } = setup(encoding, log);
      const error = new Error('post-swap writer failure');
      log.record = () => { throw error; };
      const prior = state.getState();
      const attempt = frame.observeCommit();
      pair(frame);
      assert.throws(() => attempt.commit(() => stamp('post-swap')), (actual) => actual === error);
      assert.notEqual(state.getState(), prior);
      assert.deepEqual(state.getState(), after);
      assert.equal(log.length, 0);
      landed(attempt.take());
      assert.equal(attempt.take(), undefined);
    }
    {
      const { frame, state } = setup(encoding);
      const initial = state.getState();
      const armed = frame.observeCommit();
      pair(frame, before);
      frame.commit(() => stamp('ordinary'));
      assert.equal(armed.take(), undefined);
      frame.release();
      const beforeEmpty = state.getState();
      pair(frame, before);
      armed.commit(() => stamp('net empty'));
      assert.notEqual(state.getState(), beforeEmpty);
      assert.deepEqual(state.getState(), initial);
      assert.deepEqual(armed.take(), { kind: 'unlanded' });
    }
  }
  assert.notEqual(table[0].sha256, table[1].sha256);
  console.log(JSON.stringify({ format, observed: !ordinaryOnly, recording: table }));
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
