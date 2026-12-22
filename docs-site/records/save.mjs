// Runs the evening and then the night, and saves the record of each as plain data. See README.md.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { readRecordFile } from 'footprintjs/sinks';
import { commitValueAt, keysReadFromExecutionTree } from 'foottrace';
import { evening, start } from './evening.mjs';
import { night } from './night.mjs';

const version = (name) => JSON.parse(readFileSync(new URL(`node_modules/${name}/package.json`, import.meta.url), 'utf8')).version;
const made = (...names) => ({ on: new Date().toISOString().slice(0, 10), with: Object.fromEntries(names.map((name) => [name, version(name)])) });
const save = (name, what) => writeFileSync(new URL(`${name}.json`, import.meta.url), `${JSON.stringify(what, null, 2)}\n`);

const session = await evening();
const log = session.commitLog();
save('evening', {
  made: made('hcifootprint', 'foottrace'),
  record: { initialState: start, commitLog: log },
  reads: Object.fromEntries(session.readsByStep()),
  // HACI Footprint keeps who acted in its own rows, joined to the commits by their id.
  who: Object.fromEntries(session.transitions().map(({ id, cause }) => [id, cause.principal])),
});

const town = (name) => commitValueAt(log, log.length - 1, `town.${name}`) ?? start[`town.${name}`];
const list = Object.fromEntries(['Ben', 'Ada', 'Leo', 'Mia', 'Zoe'].map((name) => [name, town(name)]));
const { initialState, commitLog, executionTree, controlDeps } = await night(list);
const reads = keysReadFromExecutionTree(executionTree);
save('night', {
  made: made('footprintjs', 'foottrace'),
  record: { initialState, commitLog },
  reads: Object.fromEntries(commitLog.map(({ runtimeStageId }) => [runtimeStageId, reads.lookup(runtimeStageId)]).filter(([, keys]) => keys?.length)),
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
