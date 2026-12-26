/** The clock on the home page: does it show what the two saved runs hold, and is its film the same in both directions? From docs-site: npm test */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { load } from './load.mjs';

const { FIRST, NOW, SAYS, STOPS, T, VISITS, WORDS, partOf } = await load('src/clock/script.ts');
const { ALL, agrees, told } = await load('src/clock/steps.ts');
const { AXIS, DEEP, GATE, PLATE, WATCH, ahead, dawn, frost, light, turned, when } = await load('src/clock/plan.ts');
const { eye } = await load('src/clock/scene/eye.ts');
const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
/** The rules of a style sheet: what each one is for, and what it says. */
const rules = (path) => [...read(path).replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, names, says]) => [names.trim(), says]);

test('each step shows what was true right after it, and who wrote it', () => {
  agrees();
  assert.equal(ALL.length, NOW);
  const shown = (no) => Object.fromEntries(ALL[no - 1].values.map(({ key, value, from }) => [key, [value, from]]));
  assert.deepEqual(shown(3), { open: ['true', 2], 'town.Leo': ['"East"', 3], 'town.Mia': ['"South"', undefined], 'town.Zoe': ['"South"', undefined], sent: ['false', undefined] });
  assert.deepEqual(shown(4), { open: ['true', 2], 'town.Leo': ['"East"', 3], 'town.Mia': ['""', 4], 'town.Zoe': ['""', 4], sent: ['false', undefined] });
  assert.deepEqual(shown(6), { 'book.Mia': ['""', 6], town: [undefined, undefined], sled: [undefined, undefined], loaded: [undefined, undefined] });
  assert.deepEqual(shown(10), { 'book.Mia': ['""', 6], town: ['""', 7], sled: ['"North"', 9], loaded: ['"parcel 4: North"', 10] });
  // what a step wrote is marked, and nothing else
  assert.deepEqual(ALL.map(({ values }) => values.filter(({ fresh }) => fresh).map(({ key }) => key)), [[], ['open'], ['town.Leo'], ['town.Mia', 'town.Zoe'], ['sent'], ['book.Mia'], ['town'], [], ['sled'], ['loaded']]);
  assert.deepEqual(ALL.map(({ by }) => by), ['the app', 'a person', 'a person', 'an AI agent', 'a person', undefined, undefined, undefined, undefined, undefined]);
});

test('each step says which one led to it', () => {
  assert.deepEqual(ALL.map(({ why }) => why.step), [undefined, undefined, 2, 2, 2, 5, 6, 7, 8, 9]);
  assert.equal(ALL[8].why.says, 'The answer in step 8 was: No town.');
  assert.equal(ALL[7].why.says, 'It read town. Step 7 wrote it.');
  assert.match(ALL[5].why.says, /came from outside, so this record ends here/);
});

test('each name, town and answer in the sentences is that of the records', async () => {
  const { EVENING, NIGHT } = await load('src/snow/story.ts');
  /** An empty town has many names. */
  const facts = (text) => (text.match(/North|South|East|West|Leo|Mia|Zoe|Ben|Ada|No town|no town|none|empt(?:y|ies|ied)|[Tt]he app|[Aa] person|[Aa]n AI agent|two|first sled|Parcel \d+/g) ?? [])
    .map((word) => (/^(?:no town|none|empt)/.test(word) ? '' : word.replace(/^(?:The|An?) |^P/, (start) => start.toLowerCase())));
  const by = (no) => ALL[no - 1].by;
  const value = (no, key) => JSON.parse(ALL[no - 1].values.find((one) => one.key === key).value);
  const { answer } = told();
  const [taken, loaded] = [ALL[8].name.toLowerCase(), value(10, 'loaded').split(':')[0]];
  const many = ['none', 'one', 'two', 'three'][ALL[3].values.filter(({ fresh, value }) => fresh && value === '""').length];
  assert.deepEqual(ALL.map(({ line }) => facts(line)), [
    [by(1), 'Mia', value(1, 'town.Mia')], [by(2)], [by(3), 'Leo', value(3, 'town.Leo')], [by(4), value(4, 'town.Mia'), many, 'Mia'], [by(5), 'Mia', value(5, 'town.Mia')],
    [], ['Mia', value(7, 'town')], [answer], [taken, value(9, 'sled')], [loaded],
  ]);
  const film = WORDS.map(({ title, text }) => facts(`${title} ${text}`));
  assert.deepEqual(film.slice(0, 5), [[], ['Mia', value(1, 'town.Mia'), value(10, 'sled')], [], [], []]);
  assert.deepEqual(Object.fromEntries(VISITS.map(({ step }, i) => [step, film[i + 5]])), {
    9: [value(9, 'sled'), taken], 8: [answer, 'Mia', value(7, 'town')], 7: ['Mia', value(7, 'town')], 6: [], 5: [by(5)], 4: [by(4), value(4, 'town.Mia'), 'Mia'], 3: [value(3, 'town.Mia')], 2: [by(2)],
  });
  assert.deepEqual([...EVENING, ...NIGHT].map(({ says }) => says && facts(says)), [
    undefined, [by(2)], undefined, [by(4), value(4, 'town.Mia'), 'Mia'], undefined, [], ['Mia', value(7, 'town')], [answer], [value(9, 'sled')], undefined,
  ]);
});

test('the film shows the values of the records', async () => {
  const { answer, app, book, mark, notTaken, steps } = told();
  assert.deepEqual([answer, notTaken], ['No town', 'Sled of that town']);
  assert.equal(mark, '⚠ also consumed args — slice may be incomplete here');
  assert.deepEqual(book, [['Ben', 'North'], ['Ada', 'South'], ['Leo', 'East'], ['Mia', ''], ['Zoe', '']]);
  assert.deepEqual(app.map(({ towns, open, sent }) => [towns.map(([, town]) => town), open, sent]), [
    [['', 'South', 'South'], false, false], [['', 'South', 'South'], true, false], [['East', 'South', 'South'], true, false], [['East', '', ''], true, false], [['East', '', ''], true, true],
  ]);
  const { told: other } = await load('src/clock/steps.ts', { 'night.json': (run) => { run.record.commitLog[3].overwrite.sled = 'West'; } });
  assert.notDeepEqual(other().steps, steps);
});

for (const [what, file, change] of [
  ['the sled did not need the decision', 'night.json', (run) => { delete run.controlDeps['no-town#3']; }],
  ['the decision did not read the town', 'night.json', (run) => { delete run.reads['is-there-a-town#2']; }],
  ['the agent did not need the open list', 'evening.json', (run) => { delete run.reads['list.remove-old#3']; for (const row of run.record.commitLog[3].trace) row.readKeys = []; }], // the record has it beside each write too
]) {
  test(`there would be no site if ${what}`, async () => {
    const { agrees } = await load('src/clock/steps.ts', { [file]: change });
    assert.throws(agrees, /way back of the records/);
  });
}

test('it goes back over the steps, one after the other, and then home', () => {
  assert.equal(when(0), NOW);
  assert.equal(when(T.dives), NOW);
  assert.equal(when(T.end), NOW);
  assert.deepEqual(VISITS.map(({ step }) => step), [9, 8, 7, 6, 5, 4, 3, 2]);
  for (const { step, at, goes } of VISITS) assert.deepEqual([when(at), when(goes)], [step, step]);
  for (let t = T.dives; t + 0.01 < VISITS.at(-1).goes; t += 0.01) assert.ok(when(t + 0.01) <= when(t) + 1e-9);
  // the clock is closed, without ice and by night at the beginning, and closed by day at the end
  assert.deepEqual([turned(0), frost(0), dawn(0)], [0, 0, 0]);
  assert.deepEqual([turned(T.end), frost(T.end), dawn(T.end)], [0, 0, 1]);
  assert.deepEqual([frost((T.frozen + T.thaws) / 2), turned((T.open + T.dives) / 2)], [1, 1]);
  // while everything is frozen no mark has light. At the end those on the way back have it
  ALL.forEach(({ no, behind }) => {
    assert.equal(light(no, T.frozen, behind), 0);
    assert.equal(light(no, T.end, behind) > 0.9, behind || no === NOW);
  });
});

test('every part has its words, a place to stop at, and room to read it', () => {
  assert.deepEqual([SAYS.length, STOPS.length], [WORDS.length, WORDS.length]);
  SAYS.forEach(([from, until], i) => {
    if (i) assert.ok(from >= SAYS[i - 1][1], `${WORDS[i].title}: not together with the words before it`);
    assert.ok(STOPS[i] > from + 0.1 || !i, `${WORDS[i].title}: they are there when it stops`);
    assert.ok(STOPS[i] < until - 0.05);
    // one part is about one window high, so each of them stays for two thirds of a window at least
    if (i) assert.ok(until - from >= 0.66, `${WORDS[i].title}: too short`);
  });
  VISITS.forEach(({ at, goes }, i) => { assert.ok(STOPS[i + 5] > at && STOPS[i + 5] < goes); });
});

test('each moment belongs to a part of the story, also between the words of two parts', () => {
  STOPS.forEach((stop, no) => assert.deepEqual(partOf(stop), { no, says: true }));
  let last = 0;
  for (let t = 0; t <= T.end; t += 0.01) {
    const { no, says } = partOf(t);
    assert.ok(no === last || no === last + 1, `${t}: from part ${last} to ${no}`);
    assert.equal(says, SAYS.some(([from, until]) => t >= from && t < until));
    last = no;
  }
  assert.equal(last, WORDS.length - 1);
});

/** The eye of the film in a window of this size. The words stand to the left of the picture, or above it. */
function looks(wide, tall) {
  const { camera, look, resize } = eye();
  const room = wide > tall ? { x: wide * 0.4, y: 14, wide: wide * 0.57, tall: tall - 22 } : { x: 6, y: tall * 0.3, wide: wide - 12, tall: tall * 0.6 };
  resize(wide, tall, [room, room, room]);
  return { camera, room, look: (t) => look(t, 0, [0, 0]) };
}
/** Its way through the film. */
function flight(wide, tall, step = 0.004) {
  const { camera, look } = looks(wide, tall);
  const all = [];
  for (let t = 0; t <= T.end; t += step) { look(t); all.push({ t, ...camera.position }); }
  return { all, at: (t) => { look(t); return [camera.position.x, camera.position.y, camera.position.z, ...camera.quaternion]; } };
}
test('in every window a watch and the name of its step can be seen whole', () => {
  for (const [wide, tall] of [[1280, 736], [1366, 704], [1920, 1016], [2560, 1376], [1024, 704], [844, 326], [820, 1116], [390, 788], [320, 520]]) {
    const { camera, look, room } = looks(wide, tall);
    /** How far below the upper edge of the window something is. */
    const down = (y, z) => ((1 - camera.position.clone().set(0, y, z).project(camera).y) / 2) * tall;
    for (const { step, at, goes } of VISITS) for (const t of [at, (at + goes) / 2, goes]) {
      look(t);
      camera.updateMatrixWorld();
      const [top, low] = [down(AXIS + WATCH.r, DEEP[step]), down(AXIS - PLATE.below - PLATE.high / 2, DEEP[step] + PLATE.before)].map(Math.round);
      // above it are the words, and below it the marks of the story
      assert.ok(top > room.y && low < room.y + room.tall, `${wide} × ${tall}, step ${step}: it goes from ${top} to ${low}, and there is room from ${room.y} to ${room.y + room.tall}`);
    }
  }
});
for (const [wide, tall] of [[1280, 736], [1920, 1016], [844, 326], [820, 1116], [390, 788], [320, 520]]) {
  test(`in a window of ${wide} × ${tall} the eye flies through the clock and through each watch, and not through its metal`, () => {
    const { all, at } = flight(wide, tall);
    const gates = [[GATE, AXIS, 2.4], ...VISITS.slice(0, -1).map(({ step }) => [DEEP[step], AXIS, WATCH.r * WATCH.open * 0.8])];
    all.slice(1).forEach(({ t, x, y, z }, i) => {
      const last = all[i];
      assert.ok([x, y, z].every(Number.isFinite) && y > 0.5, `${t}: it is above the snow`);
      assert.ok(Math.hypot(x - last.x, y - last.y, z - last.z) < 1.6, `${t}: it does not jump`);
      for (const [gate, middle, free] of gates) if ((z - gate) * (last.z - gate) < 0) assert.ok(Math.hypot(x, y - middle) < free, `${t.toFixed(2)}: ${Math.hypot(x, y - middle).toFixed(2)} from the middle at ${gate}`);
    });
    // the same moment is the same picture, from whichever side somebody comes
    const there = at(7.3);
    at(9);
    assert.deepEqual(at(7.3), there);
  });
}

test('a watch is left out of the picture only when all of it is behind the eye', async () => {
  const { caseShapes } = await load('src/clock/scene/watch.ts');
  const deep = Math.max(...Object.values(caseShapes(24)).map((shape) => { shape.computeBoundingBox(); return -shape.boundingBox.min.z; })) * WATCH.r;
  assert.ok(deep > 0.3 && deep < 0.6);
  assert.deepEqual([ahead(0), ahead(DEEP[2] - 2)], [VISITS.length, 0]);
  for (const { t, z } of flight(390, 788).all) for (const { step } of VISITS.slice(0, VISITS.length - ahead(z))) assert.ok(DEEP[step] - deep > z, `${t.toFixed(2)}: the watch of step ${step} is still there`);
});

/** As much of a page as the film needs. `scroll` goes to a moment, and `rest` lets the time go on until nothing asks for another picture, or for as many pictures as it is told. */
async function filmPage(starts) {
  const { play } = await load('src/clock/play.ts');
  const thing = (more = {}) => {
    const [says, names] = [new Map(), new Set()];
    return {
      on: {}, dataset: {}, style: { setProperty() {} }, says, clientWidth: 390, clientHeight: 788, offsetTop: 20, offsetHeight: 100, offsetLeft: 0, offsetWidth: 300,
      classList: { toggle: (name, on) => void (on ? names.add(name) : names.delete(name)), has: (name) => names.has(name) },
      getAttribute: (name) => says.get(name) ?? null, setAttribute: (name, value) => void says.set(name, value), removeAttribute: (name) => void says.delete(name),
      toggleAttribute: (name, on) => { if (on) says.set(name, ''); else says.delete(name); return on; },
      addEventListener(name, act) { this.on[name] = act; }, dispatchEvent() {}, ...more,
    };
  };
  const long = 14100;
  let [t, now, next, drawn] = [starts, 0, undefined, undefined];
  const [canvas, rail, pause, stage] = [thing(), thing({ offsetTop: 700 }), thing(), thing({ offsetHeight: 788 })];
  pause.says.set('aria-label', 'Pause the movement');
  const [cards, stops] = [WORDS.map(() => thing()), WORDS.map(() => thing())];
  const one = { canvas, '.stage': stage, '.parts': rail, '.push': pause };
  const root = thing({ querySelector: (name) => one[name], querySelectorAll: (name) => (name === '[data-say]' ? cards : stops), getBoundingClientRect: () => ({ top: 56 - (t / T.end) * long, height: long + 788 }) });
  const sees = class { observe() {} };
  Object.assign(globalThis, {
    window: thing(), document: thing({ hidden: false, fonts: thing() }), innerWidth: 390, innerHeight: 844, devicePixelRatio: 1, ResizeObserver: sees, IntersectionObserver: sees,
    matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ top: '56px', getPropertyValue: () => '0' }), requestAnimationFrame: (act) => { next = act; return 1; },
  });
  play(root, {}, () => ({ draw: (at, clock) => { drawn = { at, clock }; }, resize() {}, prepare() {} }));
  const rest = (pictures = 3000) => { for (let i = 0; i < pictures && next; i++) { const act = next; next = undefined; now += 16; act(performance.now() + now); } return next === undefined; };
  const scroll = (to) => { t = to; window.on.scroll(); };
  scroll(starts);
  return { cards, stops, pause, root, rest, scroll, drawn: () => drawn, here: () => stops.flatMap(({ says }, i) => (says.has('aria-current') ? [i] : [])), told: () => cards.flatMap(({ classList }, i) => (classList.has('on') ? [i] : [])) };
}

test('one button stops everything that moves by itself, and the story still goes with the page', async () => {
  const { drawn, here, pause, rest, root, scroll, told } = await filmPage(0);
  assert.equal(rest(50), false, 'it moves by itself');
  const { clock } = drawn();
  assert.ok(clock > 0.5);
  pause.on.click();
  assert.deepEqual([pause.says.get('aria-pressed'), pause.title], ['true', 'Let it move again']);
  assert.equal(rest(5), true, 'then nothing asks for another picture');
  assert.deepEqual([drawn().clock, root.says.has('data-moves')], [clock, false]);
  scroll(STOPS[6]);
  assert.equal(rest(), true);
  assert.deepEqual([drawn(), here(), told()], [{ at: STOPS[6], clock }, [6], [6]]);
  pause.on.click();
  assert.deepEqual([pause.says.get('aria-pressed'), pause.title], ['false', 'Pause the movement']);
  assert.equal(rest(50), false);
  assert.ok(drawn().clock > clock);
});

test('also between two parts, and after a jump, one mark says where we are', async () => {
  const between = (SAYS[1][1] + SAYS[2][0]) / 2;
  const { here, rest, scroll, stops, told } = await filmPage(between);
  rest(3);
  assert.deepEqual([here(), told()], [[1], []]);
  scroll(STOPS[9]);
  rest(3);
  assert.deepEqual([here(), told()], [[9], [9]]);
  assert.deepEqual(stops.flatMap(({ classList }, i) => (classList.has('past') ? [i] : [])), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('the hand that somebody pulls stops at the first step and at the last one', async () => {
  const { pulled } = await load('src/clock/turn.ts');
  const way = (from, ...points) => points.reduce((at, to) => pulled(at, to, NOW), from);
  assert.equal(way(10, 9.4), 9.4);
  assert.equal(way(10, 9.6, 0.3), 10); // over the top
  assert.equal(way(10, 8, 6, 4, 2, 0.4), 1);
  assert.equal(way(1, 9.8), 1); // over the top from the other side
  assert.equal(way(1, 3, 5.5, 8, 9.9, 0.1), 10);
});

test('whoever goes to another step chooses it, and the page stays where it is', async () => {
  const { turn } = await load('src/clock/turn.ts');
  const hears = () => ({ on: {}, addEventListener(name, act) { this.on[name] = act; }, setAttribute() {}, removeAttribute() {} });
  const marks = ALL.map(({ no }) => ({ id: `step-${no}`, checked: no === NOW, focus(how) { this.how = how; } }));
  const [grip, label] = [{ ...hears(), closest: () => ({}) }, { ...hears(), htmlFor: 'step-9' }];
  globalThis.IntersectionObserver = class { observe() {} };
  turn({ ...hears(), querySelector: () => grip, querySelectorAll: (names) => (names.startsWith('input') ? marks : [label]) });
  let alone = true; // then the browser would choose it, and scroll to it
  label.on.click({ preventDefault() { alone = false; } });
  assert.deepEqual([alone, marks[8].checked, marks[8].how], [false, true, { preventScroll: true }]);
});

test('the whole story can be read aloud, also the parts that are not there at this moment', () => {
  const parts = rules('clock/clock.css').filter(([names]) => /\[data-say\]$/.test(names) || /\[data-say\]\.on,/.test(names));
  assert.ok(parts.length > 3);
  for (const [names, says] of parts) assert.doesNotMatch(says, /visibility|display: none/, names);
  assert.doesNotMatch(read('clock/play.ts'), /\binert\b|\.hidden\b.*card|aria-hidden/);
  // but nobody comes to a link that cannot be seen: not before the film is there, and not in a part that is away
  const away = rules('clock/clock.css').filter(([names]) => /\[data-say\]:not\(\.on\) a\b/.test(names) && /\.last a\b/.test(names));
  assert.deepEqual(away.map(([, says]) => /visibility: hidden/.test(says)), [true]);
});

test('what cannot be read from a picture is there as words, and only once', () => {
  const [film, own] = [read('clock/Film.astro'), read('clock/Turn.astro')];
  assert.match(film, /alt=\{FIRST\}/);
  assert.match(FIRST, /^A pocket watch .+ ten boot prints .+ North\.$/);
  // each mark of the watch says which step it is. The same words beside it are for the eye
  assert.match(own, /aria-label=\{`Step \$\{no\}: \$\{name\}`\} \/><span aria-hidden="true">Step \{no\}: \{name\}<\/span>/);
  // the figures on the boards are no words that somebody looks for
  for (const [page, many] of [[film, 1], [own, 2]]) assert.equal(page.match(/<(?:dl|thead)\b[^>]* data-pagefind-ignore/g)?.length, many);
});

test('the board says who did a step before it says what was true then', () => {
  for (const [file, value] of [['clock/Film.astro', '<dt>{seen.key}</dt>'], ['clock/Turn.astro', '<table>']]) {
    const [step, by, then] = ['<dt>Step</dt>', '<dt>By</dt>', value].map((part) => read(file).indexOf(part));
    assert.ok(step > 0 && step < by && by < then, file);
  }
});

test('the still picture never lies over the film', () => {
  const still = rules('clock/clock.css').filter(([names]) => /\.still$/.test(names));
  // it is away while the film runs, and what places it holds only without the film
  assert.deepEqual(still.map(([names]) => names), ['.is-live .still', '.clock:not(.is-live) .still', '.clock:not(.is-live) .still']);
  assert.match(still[0][1], /display: none/);
});

test('the counter turns by the height of one of its rows', () => {
  const says = (name) => rules('clock/turn.css').find(([names]) => names === name)[1];
  const high = [/height: ([\d.]+em);/.exec(says('.turn .count'))?.[1], /translate: 0 calc\(\(1 - var\(--at\)\) \* ([\d.]+em)\);/.exec(says('.turn .count span'))?.[1], /height: ([\d.]+em);/.exec(says('.turn .count i'))?.[1]];
  assert.deepEqual(high, ['1.3em', '1.3em', '1.3em']);
});

test('the pictures of the clock are there', () => {
  const files = ['hand', 'marks', 'tall', 'watch', 'wide'].flatMap((name) => ['avif', 'webp'].map((kind) => `${name}.${kind}`));
  assert.deepEqual(readdirSync(new URL('../src/clock/pictures', import.meta.url)).sort(), files);
});
