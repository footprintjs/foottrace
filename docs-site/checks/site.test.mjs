/** Do the pages say what the saved runs hold? What is compared, and what is not: records/README.md. From docs-site: npm test */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { bundle, load } from './load.mjs';

const at = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(at(path), 'utf8');
const json = (path) => JSON.parse(read(path));

test('the pages say what the saved runs hold', async () => {
  (await load('src/snow/story.ts')).agrees();
  (await load('src/how/shown.ts')).agree();
  (await load('src/features/shown.ts')).agree();
});

for (const [what, page, file, change, says] of [
  ['the towns were removed by a person', 'src/snow/story.ts', 'evening.json', (run) => { run.who['list.remove-old#3'] = 'user'; }, /an AI agent had emptied it/],
  ['the last step of the night has another name', 'src/snow/story.ts', 'night.json', (run) => { run.record.commitLog[4].stage = 'Wait'; }, /the names of the stages/],
  ['the sled did not need the decision', 'src/snow/story.ts', 'night.json', (run) => { delete run.controlDeps['no-town#3']; }, /the steps on the way back/],
  ['the sled went South', 'src/how/shown.ts', 'night.json', (run) => { run.record.commitLog[3].overwrite.sled = 'South'; }, /when the sled was chosen/],
  ['the person wrote the town of Ada', 'src/snow/story.ts', 'evening.json', ({ record: { commitLog: [, , leo] } }) => { leo.overwrite = { 'town.Ada': 'East' }; leo.trace[0].path = 'town.Ada'; }, /what each step of the evening wrote/],
  ['nothing was written when the list was sent', 'src/snow/story.ts', 'evening.json', ({ record: { commitLog } }) => { Object.assign(commitLog[4], { overwrite: {}, trace: [] }); }, /what each step of the evening wrote/],
  ['the list was not sent', 'src/snow/story.ts', 'evening.json', ({ record: { commitLog } }) => { commitLog[4].overwrite.sent = false; }, /what each step of the evening wrote/],
  ['another parcel was loaded', 'src/snow/story.ts', 'night.json', ({ record: { commitLog } }) => { commitLog[4].overwrite.loaded = 'parcel 5: North'; }, /what each step of the night wrote/],
  ['the last step of the night merged something in', 'src/snow/story.ts', 'night.json', ({ record: { commitLog } }) => { commitLog[4].updates.late = ['parcel 9']; }, /what each step of the night wrote/],
  ['the last step of the night deleted the sled', 'src/snow/story.ts', 'night.json', ({ record: { commitLog } }) => { commitLog[4].trace.push({ path: 'sled', verb: 'delete' }); }, /what each step of the night wrote/],
  ['the night had another list than the evening', 'src/snow/story.ts', 'night.json', (run) => { run.record.commitLog[0].overwrite.book.Ben = 'South'; }, /the night got the list of that evening/],
  ['Mia had no town when the evening began', 'src/snow/story.ts', 'evening.json', (run) => { run.record.initialState['town.Mia'] = ''; }, /Mia lives in the South/],
  ['nobody needed the open list to send it', 'src/how/shown.ts', 'evening.json', (run) => { delete run.reads['list.send-list#4']; }, /who needed the open list/],
  ['the night that was killed came to its end', 'src/features/shown.ts', 'cut.json', ({ entries }) => { entries.push({ kind: 'closed', address: entries[0].address, at: 0, outcome: 'ok', commits: 3 }); }, /three steps are left/],
]) {
  test(`there would be no site if ${what}`, async () => {
    const { agrees, agree = agrees } = await load(page, { [file]: change });
    assert.throws(agree, says);
  });
}

test('the night that was killed began like the whole night', () => {
  const kept = json('records/cut.json').entries.filter(({ kind }) => kind === 'commit').map(({ bundle: { runtimeStageId, overwrite } }) => ({ runtimeStageId, overwrite }));
  const whole = json('records/night.json').record.commitLog.map(({ runtimeStageId, overwrite }) => ({ runtimeStageId, overwrite }));
  assert.deepEqual(kept, whole.slice(0, 3));
});

test('a secret is nowhere in its record', async () => {
  const { inProgram, record } = await load('records/secret.ts');
  assert.ok(!JSON.stringify(record).includes(inProgram));
});

test('the program of the quick start prints what the page shows', async () => {
  const { stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-'], { input: await bundle('records/own.mjs'), encoding: 'utf8' });
  assert.equal(stderr, '');
  assert.equal(stdout, read('records/own.txt'));
});

test('the answer of the quick start has what the program began with, and its text does not', async (t) => {
  t.mock.method(console, 'log', () => {});
  const { answer } = await load('records/own.mjs');
  const [addUp] = answer.root.parents;
  assert.deepEqual([addUp.stageId, addUp.preRunReads.keys], ['add-up', ['price', 'parcels']]);
  assert.doesNotMatch(read('records/own.txt').split('\nSLICE ')[1], /price|parcels/);
});

test('the pictures light the tracks that foottrace names', async () => {
  const { EVENING, NIGHT, lit } = await load('src/snow/story.ts');
  const numbers = (tracks) => tracks.flatMap((track, i) => (lit(track) ? [i] : [])).join();
  const [, ...made] = read('pictures/make.sh').match(/^evening=(\S+); night=(\S+); both=(\S+)$/m);
  assert.deepEqual(made, [numbers(EVENING), numbers(NIGHT), numbers([...EVENING, ...NIGHT])]);
});

test('every picture is there, by day and by night', () => {
  const each = { start: ['', '-plain', '-tall', '-tall-plain'], walk: ['', '-lit', '-tall', '-tall-lit'], open: ['', '-lit'], marked: ['', '-lit'], row: ['', '-lit', '-plain'], one: [''] };
  const names = Object.entries(each).flatMap(([name, kinds]) => ['day', 'night'].flatMap((light) => kinds.flatMap((kind) => ['avif', 'webp'].map((file) => `${name}-${light}${kind}.${file}`))));
  assert.deepEqual(readdirSync(at('src/snow/pictures')).sort(), names.sort());
});

test('the tracks stand where the pages put their words', () => {
  const { open, marked, row, walk, 'walk-tall': tall } = json('src/snow/spots.json');
  for (const { prints } of [open, marked, row, walk, tall]) for (const [x, y] of prints) assert.ok(x > 4 && x < 96 && y > 2 && y < 98, `${x}, ${y}`);
  // the newest track is the highest one
  for (const { prints } of [walk, tall]) prints.slice(1).forEach(([, y], i) => assert.ok(y < prints[i][1]));
  // one track in each fifth of the row
  row.prints.forEach(([x], i) => assert.ok(Math.abs(x - (10 + 20 * i)) < 1, `${x}`));
});
