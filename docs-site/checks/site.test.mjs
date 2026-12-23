/** Do the pages, the film and the pictures say what the saved runs hold? What is compared, and what is not: records/README.md. From docs-site: npm test */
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

// ---- The film and the pictures. They are drawn before the site is built, so their words are kept, and compared here.
test('the film and the pictures light the tracks that foottrace names', async () => {
  (await load('src/home-film/tale.ts')).agrees();
  const { agrees } = await load('src/home-film/tale.ts', { 'night.json': (run) => { delete run.controlDeps['no-town#3']; } });
  assert.throws(agrees, /way back of the records/);
});

test('the words in the pictures are what the saved runs hold', async () => {
  const { words } = await load('src/shots/words.ts');
  assert.deepEqual(json('src/shots/shots.json').words, JSON.parse(JSON.stringify(words())));
  const { words: other } = await load('src/shots/words.ts', { 'night.json': (run) => { run.record.commitLog[4].overwrite.loaded = 'parcel 5: North'; } });
  assert.notDeepEqual(json('src/shots/shots.json').words, JSON.parse(JSON.stringify(other())));
});

test('every step of every picture is there, and lies inside of its picture', async () => {
  const { shots } = json('src/shots/shots.json');
  const { SHOTS } = await load('pictures/shots.ts');
  assert.deepEqual(Object.fromEntries(Object.entries(shots).map(([name, { size, parts }]) => [name, [...size, parts.length + 1]])), Object.fromEntries(Object.keys(shots).map((name) => [name, [...SHOTS[name].size, SHOTS[name].steps]])));
  assert.deepEqual(Object.keys(shots).sort(), Object.keys(SHOTS).sort());
  const files = Object.entries(shots).flatMap(([name, { parts }]) => ['', ...parts].flatMap((_, step) => ['avif', 'webp'].map((kind) => `${name}-${step}.${kind}`)));
  assert.deepEqual(readdirSync(at('src/shots/pictures')).sort(), files.sort());
  for (const { size: [wide, high], parts, ground } of Object.values(shots)) {
    assert.match(ground, /^#[0-9a-f]{6}$/);
    for (const [x, y, w, h] of parts) assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= wide && y + h <= high);
  }
  const { seen } = await load('src/shots/seen.ts');
  assert.deepEqual(Object.keys(seen).sort(), Object.keys(shots).sort());
});

test('the film has words for every moment, and time to read them', async () => {
  const { BEATS, T, sentences } = await load('src/home-film/script.ts');
  assert.equal(BEATS[0].from, 0);
  assert.equal(new Set(BEATS.map(({ id }) => id)).size, BEATS.length);
  BEATS.forEach(({ from, to, still, h, s, name }, i) => {
    const next = BEATS[i + 1]?.from ?? T.end;
    assert.ok(from < Math.min(to, T.end) && to <= (BEATS[i + 1]?.from ?? Infinity), `${name}: when it is shown`);
    assert.ok(still >= from && still <= Math.min(to, T.end), `${name}: its still is one of its own`);
    // four words in a second, and one second to find them
    assert.ok(Math.min(to, next) - from >= 1 + `${h} ${s}`.trim().split(/\s+/).length / 4 || i === BEATS.length - 1, `${name}: too short`);
    assert.equal(sentences(h).flat().map(({ word }) => word).join(' '), h);
  });
});

test('the tracks of the film come one after the other, and its light goes back over them', async () => {
  const { EVENING, NIGHT, REACHED, depth, light } = await load('src/home-film/plan.ts');
  const { BACK, T } = await load('src/home-film/script.ts');
  for (const all of [NIGHT, EVENING]) all.slice(1).forEach(({ at: when }, i) => assert.ok(when > all[i].at));
  for (const [kind, all] of [['night', NIGHT], ['evening', EVENING]]) {
    const night = kind === 'night';
    all.forEach((one, i) => {
      assert.equal(depth(one, i, night, one.at - 0.01), 0);
      assert.ok(depth(one, i, night, T.end) > 0.99);
      assert.equal(light(i, night, T.end) === 1, BACK[kind].includes(i));
    });
    REACHED[kind].slice(1).forEach((when, i) => assert.ok(when > REACHED[kind][i]));
  }
  // while somebody guesses, the snow is empty
  NIGHT.forEach((one, i) => assert.ok(depth(one, i, true, T.title - 0.5) < 0.01));
});

test('on a phone the signs of the first picture stand under its words', async () => {
  const { eye } = await load('src/home-film/scene/eye.ts');
  const { POLES, high } = await load('src/home-film/plan.ts');
  const { BEATS } = await load('src/home-film/script.ts');
  // the upper edge of a sign: its pole leans back a little, see scene/things.ts
  const [lean, up, front] = [-0.16, 1.5 + 0.42 * 2.04, 0.14];
  const [rises, back] = [up * Math.cos(lean) - front * Math.sin(lean), up * Math.sin(lean) + front * Math.cos(lean)];
  // how wide and high the picture is, and where the words end, as measured in Safari's engine
  for (const [wide, tall, words] of [[320, 544, 314], [360, 544, 276], [375, 544, 279], [390, 563, 283], [393, 558, 283], [412, 659, 287], [430, 638, 291], [600, 799, 321], [768, 853, 262]]) {
    const { camera, look, resize } = eye();
    resize(wide, tall, words);
    for (let t = 0; t < BEATS[0].to; t += 0.2) {
      const at = look(t, t);
      camera.updateMatrixWorld();
      for (const [x, z] of POLES) {
        const { y } = at.set(x, high(x, z) + rises, z + back).project(camera);
        assert.ok(((1 - y) / 2) * tall > words + 5, `${wide} x ${tall} at ${t.toFixed(1)} s`);
      }
    }
  }
});
