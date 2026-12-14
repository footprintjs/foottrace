import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';

// The writer and reader deliberately use different module formats and processes.
// The child receives just its authorized revision. It cannot reach the writer's log.
const consumer = `
import { DatabaseSync } from 'node:sqlite';
import { createStoredCommitRecordGraph, explain, openSqliteCommitIndex } from 'foottrace/cause';
const [path, json] = process.argv.slice(1);
const ref = JSON.parse(json);
const db = new DatabaseSync(path, { readOnly: true });
const reads = [], plans = new Set();
const store = {
  prepare(sql) {
    const statement = db.prepare(sql);
    return { get(...args) {
      reads.push(args.slice(3));
      if (reads.length <= 5) {
        for (const {detail} of db.prepare("EXPLAIN QUERY PLAN "+sql).all(...args)) plans.add(detail);
      }
      return statement.get(...args);
    } };
  }
};
const host = openSqliteCommitIndex(store, ref, q => q.address.logRunId === 'sample');
const graph = createStoredCommitRecordGraph(host, {maxCommits:4096});
const id = (i,key) => graph.nodeId(ref.address, { commitIdx:i, runtimeStageId:'stage#'+i, key });
const source = id(0, 'source'), target = id(ref.commits-1, 'answer');
const finding = await explain(graph, target, {includeBackward:true,timeoutMs:5000});
console.log(JSON.stringify({
  reads, plans:[...plans],
  exact: finding.backward?.edges.length === 1 && finding.backward.edges[0].from === target &&
    finding.backward.edges[0].to === source && finding.backward.edges[0].attribution === 'per-write',
  partial: finding.confidence === 'incomplete' && finding.rootCause === undefined
}));
db.close();
`;

const load = createRequire(import.meta.url);
const { EventLog, RecordFrame, SharedMemory } = load('foottrace/write') as typeof import('../../src/write.js');
const { writeSqliteCommitIndex } = load('foottrace/cause') as typeof import('../../src/cause.js');

it.each([2, 256, 4096])(
  'reopens %i native commits in ESM, consulting only five addressed pages',
  async (size) => {
    const temporary = mkdtempSync(join(tmpdir(), 'foottrace-sqlite-'));
    try {
      const file = join(temporary, 'test.sqlite');
      const state = new SharedMemory(undefined, {});
      const log = new EventLog(state.getState());
      const end = size - 1;
      for (let i = 0; i < size; i++) {
        const frame = new RecordFrame(state, log);
        frame.useEncoding({ commitValues: 'full', writeProvenance: 'reads-prefix' });
        if (i === end) frame.noteRead([], 'source');
        frame.write(frame.at([], i === end ? 'answer' : i === 0 ? 'source' : 'unrelated'), i, 'set');
        frame.commit(() => ({ stage: 'Run', stageId: 'stage', runtimeStageId: 'stage#' + i }));
      }
      const db = new DatabaseSync(file);
      const ref = await writeSqliteCommitIndex(
        db,
        { address: { logRunId: 'sample', drillPath: [] }, commitLog: log.list() },
        'r1',
        { maxCommits: 4096, maxFields: 200_000 },
      ).finally(() => db.close());
      const line = execFileSync(process.execPath, ['--input-type=module', '-e', consumer, file, JSON.stringify(ref)], {
        cwd: resolve(__dirname, '../..'),
        encoding: 'utf8',
        timeout: 15000,
        maxBuffer: 16384,
        env: { PATH: process.env.PATH },
      });
      const { reads, plans, exact, partial } = JSON.parse(line);
      expect(exact).toBe(true);
      expect(partial).toBe(true);
      const expected = [
        ['header', '""', end],
        ['field', '"answer"', end],
        ['writer', '"source"', end],
        ['header', '""', 0],
        ['field', '"source"', 0],
      ];
      // One membership probe then one freshness probe after asynchronous verification.
      expect(reads).toEqual(expected.flatMap((row) => [row, row]));
      expect(plans.join('|')).not.toMatch(/SCAN|TEMP B-TREE/);
      expect(plans.join('|')).toContain('PRIMARY KEY');
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  },
  30000,
);
