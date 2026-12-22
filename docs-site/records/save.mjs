// Runs the evening and then the night, and saves the record of each as plain data. See README.md.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { readRecordFile } from 'footprintjs/sinks';
import { keysReadFromExecutionTree, stateAt } from 'foottrace';
import { act, app, EVENING } from './evening.mjs';
import { night } from './night.mjs';

const version = (name) => JSON.parse(readFileSync(new URL(`node_modules/${name}/package.json`, import.meta.url), 'utf8')).version;
const made = (...names) => ({ on: new Date().toISOString().slice(0, 10), with: Object.fromEntries(names.map((name) => [name, version(name)])) });
const save = (name, what) => writeFileSync(new URL(`${name}.json`, import.meta.url), `${JSON.stringify(what, null, 2)}\n`);
/** The evening and the night are only saved if their start and their commits give the state that the program itself had at the end. */
function whole(record, state) {
  assert.deepEqual(stateAt(record, record.commitLog.length - 1).state, state);
  return record;
}

// The pages say that three of the actions needed an open list. So the app has to refuse them while it is closed.
const closed = await app();
for (const [action, ...how] of EVENING.slice(1)) assert.equal(await act(closed, action, ...how), false, `${action} in a closed list`);

const session = await app();
const initialState = structuredClone(session.state());
for (const [action, ...how] of EVENING) assert.equal(await act(session, action, ...how), true, action);
const after = session.state();
save('evening', {
  made: made('hcifootprint', 'foottrace'),
  record: whole({ initialState, commitLog: session.commitLog() }, after),
  reads: Object.fromEntries(session.readsByStep()),
  // HACI Footprint keeps who acted in its own rows, joined to the commits by their id.
  who: Object.fromEntries(session.transitions().map(({ id, cause }) => [id, cause.principal])),
});

const list = Object.fromEntries(Object.entries(after).filter(([key]) => key.startsWith('town.')).map(([key, town]) => [key.slice('town.'.length), town]));
const { sharedState, controlDeps, executionTree, ...run } = await night(list);
const reads = keysReadFromExecutionTree(executionTree);
save('night', {
  made: made('footprintjs', 'foottrace'),
  record: whole({ initialState: run.initialState, commitLog: run.commitLog }, sharedState),
  reads: Object.fromEntries(run.commitLog.map(({ runtimeStageId }) => [runtimeStageId, reads.lookup(runtimeStageId)]).filter(([, keys]) => keys?.length)),
  controlDeps,
});

// The night that was killed: what is in its file afterwards.
const folder = mkdtempSync(`${tmpdir()}/night-`);
const { signal } = spawnSync(process.execPath, [new URL('cut.mjs', import.meta.url).pathname, `${folder}/night.jsonl`, JSON.stringify(list)]);
if (signal !== 'SIGKILL') throw new Error('The night was not killed');
save('cut', { made: made('footprintjs', 'foottrace'), signal, entries: readRecordFile(`${folder}/night.jsonl`).entries });
rmSync(folder, { recursive: true });

// What the quick start prints.
writeFileSync(new URL('own.txt', import.meta.url), spawnSync(process.execPath, [new URL('own.mjs', import.meta.url).pathname], { encoding: 'utf8' }).stdout);
