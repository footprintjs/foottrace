import { describe, expect, it } from 'vitest';
import { EventLog, RecordFrame, SharedMemory } from '../../src/write.js';
import { recordPatch } from '../helpers/recordPatch.js';

describe('cause graph input fixtures', () => {
  it.each(['full', 'delta'] as const)('matches the %s writer for a literal dot and nested siblings', (commitValues) => {
    const events = new EventLog({});
    const frame = new RecordFrame(new SharedMemory(undefined, {}), events);
    frame.useEncoding({ commitValues, writeProvenance: 'reads-prefix' });
    frame.write(['a.b'], 7, 'set');
    frame.write(['a', 'b'], 7, 'set');
    frame.write(['a', 'c'], 7, 'set');
    frame.commit(() => ({ stage: 's', stageId: 's', runtimeStageId: 's#0' }));
    frame.release();

    const saved = events.list()[0].overwrite;
    expect(saved).toEqual({ 'a.b': 7, a: { b: 7, c: 7 } });
    expect(recordPatch(['a.b', 'a\u001fb', 'a\u001fc'], 7)).toEqual(saved);
  });
});
