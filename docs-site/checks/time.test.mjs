/** The line of time on the home page: does it hold what the two saved runs hold, and does it run in both directions? From docs-site: npm test */
import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from './load.mjs';

const { BEATS, FOUND, NOW, STEPS, T, WHEN } = await load('src/time-film/script.ts');
const { PRINTS, at, depth, held, here, light, loaded } = await load('src/time-film/plan.ts');

test('each stop shows what was true right after its step', async () => {
  const { ALL, agrees } = await load('src/time-film/moments.ts');
  agrees();
  assert.equal(ALL.length, NOW + 1);
  const shown = (step) => Object.fromEntries(ALL[step].values.map(({ key, value }) => [key, value]));
  assert.deepEqual(shown(2), { open: 'true', 'town.Leo': '"East"', 'town.Mia': '"South"', 'town.Zoe': '"South"', sent: 'false' });
  assert.deepEqual(shown(3), { open: 'true', 'town.Leo': '"East"', 'town.Mia': '""', 'town.Zoe': '""', sent: 'false' });
  assert.deepEqual(shown(5), { 'book.Mia': '""', town: undefined, sled: undefined, loaded: undefined });
  assert.deepEqual(shown(9), { 'book.Mia': '""', town: '""', sled: '"North"', loaded: '"parcel 4: North"' });
  // what a step wrote is marked, and nothing else
  assert.deepEqual(ALL.map(({ values }) => values.filter(({ fresh }) => fresh).map(({ key }) => key)), [[], ['open'], ['town.Leo'], ['town.Mia', 'town.Zoe'], ['sent'], ['book.Mia'], ['town'], [], ['sled'], ['loaded']]);
  assert.equal(ALL[3].by, 'an AI agent');
});

test('there would be no site if other steps led back from the answer', async () => {
  const { agrees } = await load('src/time-film/moments.ts', { 'night.json': (run) => { delete run.controlDeps['no-town#3']; } });
  assert.throws(agrees, /way back of the records/);
});

test('the time runs in both directions: a step is there from its moment on, and gone before it', () => {
  const moment = (when) => held(at(0), when, 1);
  PRINTS.forEach((_, step) => {
    assert.ok(depth(step, moment(step)) > 0.99);
    if (step) assert.equal(depth(step, moment(step - 1)), 0);
    assert.equal(here(step, step), 1);
  });
  assert.equal(loaded(NOW), 1);
  assert.equal(loaded(NOW - 1), 0);
  // the same place on the line is the same picture, from whichever side somebody comes
  assert.deepEqual(moment(6), held(at(0), 6, 1));
});

test('the hand has the time for itself: no wind, and the camera goes along', () => {
  for (const { from } of BEATS) {
    const { told, wind, dawn, when } = held(at(from + 0.5), 3, 1);
    assert.deepEqual([told, wind, dawn, when], [0, 0, 0, 3]);
  }
});

test('the film goes back over the steps that the records name, and then forward to the present', () => {
  WHEN.slice(1).forEach(([when], i) => assert.ok(when >= WHEN[i][0]));
  for (const [step, when] of FOUND) assert.ok(Math.abs(at(when + 0.2).when - step) < 0.05, `step ${step}`);
  for (const [step] of FOUND) assert.ok(light(step, at(T.end), T.end) >= 0.8);
  assert.equal(at(0).when, 4.5);
  assert.equal(at(T.end).when, NOW);
  assert.equal(Math.min(...Array.from({ length: 700 }, (_, i) => at(i / 10).when)), 1);
  // while somebody guesses, nothing of the night is there
  for (const step of STEPS.night) assert.ok(depth(step, at(T.title - 0.5)) < 0.01);
});

test('the film has words for every moment, and time to read them', () => {
  assert.equal(BEATS[0].from, 0);
  assert.equal(new Set(BEATS.map(({ id }) => id)).size, BEATS.length);
  BEATS.forEach(({ from, to, h, s, id }, i) => {
    const next = BEATS[i + 1]?.from ?? T.end;
    assert.ok(from < Math.min(to, T.end) && to <= next || i === BEATS.length - 1, `${id}: when it is shown`);
    // four words in a second, and one second to find them
    assert.ok(Math.min(to, next) - from >= 1 + `${h} ${s}`.trim().split(/\s+/).length / 4, `${id}: too short`);
  });
});
