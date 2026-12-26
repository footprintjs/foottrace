/** The part that asks "why did this happen?": are its clues what foottrace gives back, does the lens find them, and is each picture in the look of its question? From docs-site: npm test */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { load } from './load.mjs';
import { standIn, thing } from './stand-in.mjs';

const at = (path) => fileURLToPath(new URL(`../src/${path}`, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8');
const [{ CASE, CLUES, OTHER }, { PRINTS, VIEWS, spotsOf }, { lens, under }, { NIGHT, sled, MARK }, { SHOTS }, { NOIR }, { FEATURES }] = await Promise.all(
  ['src/detective/case.ts', 'src/detective/plan.ts', 'src/detective/lens.ts', 'src/snow/story.ts', 'pictures/shots.ts', 'pictures/looks.ts', 'src/by-feature/list.ts'].map((path) => load(path)),
);
const views = Object.entries(VIEWS);
/** How wide a print is found around the middle of the glass, on a phone and in a wide window (detective.css). */
const near = (name) => ({ tall: 0.56, wide: 0.4 })[name] * 0.19;

test('the clues are the steps on the way back that foottrace gives, the newest first', () => {
  assert.equal(CASE, 'Mia lives in the South. Why did her parcel go North?');
  assert.deepEqual(CLUES.map(({ print }) => NIGHT[print].id), sled.ids);
  assert.deepEqual(CLUES.map(({ print }) => print), [3, 2, 1, 0]);
  for (const { print, step, says, line } of CLUES) {
    assert.equal(step, print + 6, 'the clock has the five steps of the evening before it');
    assert.ok(says && sled.text.includes(line.replace(` ${MARK}`, '')), line);
  }
  assert.deepEqual(CLUES.map(({ line }) => line.includes(MARK)), [false, false, false, true], 'the last one says that it came from outside');
});
test('a print that is no clue is one that came later', () => {
  assert.equal(CLUES.length + OTHER.length, PRINTS.length);
  assert.equal(PRINTS.length, NIGHT.length);
  for (const { print } of OTHER) assert.ok(print > Math.max(...CLUES.map((clue) => clue.print)));
});

for (const [name, view] of views) {
  const [spots, ratio] = [spotsOf(view), view.size[1] / view.size[0]];
  test(`the lens finds each print where it is, and nothing beside the way: ${name}`, () => {
    spots.forEach((spot, i) => assert.equal(under(spot, spots, ratio, near(name)), i));
    for (const [x, y] of spots) assert.ok(x > 0.06 && x < 0.94 && y > 0.06 && y < 0.94, 'the lens can reach it');
    assert.equal(under([0.82, 0.17], spots, ratio, near(name)), undefined, 'where it waits');
    assert.equal(under([0.05, 0.05], spots, ratio, near(name)), undefined);
  });
  test(`in the picture for the glass, those that led to the answer are green, and the other one is not: ${name}`, async () => {
    const [dark, seen] = await Promise.all(['dark', 'seen'].map((step) => sharp(at(`detective/pictures/${name}-${step}.webp`)).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
    const { width, height } = seen.info;
    assert.deepEqual([width, height], [...view.size]);
    const green = ({ data }, [x, y]) => {
      let [much, all] = [0, 0];
      const far = Math.round(width * 0.03);
      for (let v = -far; v <= far; v++) for (let u = -far; u <= far; u++) {
        const i = ((Math.round(y * height) + v) * width + Math.round(x * width) + u) * 3;
        much += data[i + 1] - Math.max(data[i], data[i + 2]) > 40 ? 1 : 0;
        all += 1;
      }
      return much / all;
    };
    spots.forEach((spot, print) => {
      const led = CLUES.some((clue) => clue.print === print);
      assert.equal(green(dark, spot), 0, `print ${print} has a colour before anybody looked`);
      assert.ok(led ? green(seen, spot) > 0.08 : green(seen, spot) === 0, `print ${print} is ${led ? 'not ' : ''}green`);
    });
  });
}

/** The street and the file as plain things. Less motion is asked for, so that the lens is where it goes at once, unless there is a list for the pictures of its way. */
function street(t, name, pictures) {
  const [wide, high] = VIEWS[name].size;
  const box = { left: 0, top: 0, width: wide, height: high };
  const names = Object.fromEntries(['.street', '[data-lens]', '[data-subtitle]', '[data-next]', '[data-again]', '[data-asks]'].map((one) => [one, thing({ hidden: true, getBoundingClientRect: () => box })]));
  Object.assign(names['[data-lens]'], { clientWidth: wide * near(name) / 0.19, contains: () => false, setPointerCapture() {} });
  const clues = CLUES.map(({ print, says }) => thing({ dataset: { print: String(print) }, querySelector: () => ({ textContent: says }) }));
  const root = thing({
    dataset: { spots: JSON.stringify({ tall: spotsOf(VIEWS.tall), wide: spotsOf(VIEWS.wide) }), other: JSON.stringify(Object.fromEntries(OTHER.map(({ print, says }) => [print, says]))) },
    querySelector: (one) => names[one], querySelectorAll: (one) => (one === '[data-print]' ? clues : []),
  });
  standIn(t, { matchMedia: () => ({ matches: !pictures }), requestAnimationFrame: (does) => pictures.push(does), cancelAnimationFrame() {}, ResizeObserver: class { observe() {} }, IntersectionObserver: class { observe() {} } });
  lens(root);
  return {
    root, held: names['[data-lens]'], next: names['[data-next]'], again: names['[data-again]'], asks: names['[data-asks]'],
    says: () => names['[data-subtitle]'].textContent, found: () => clues.map(({ classList }) => classList.contains('found')),
    touch: ([x, y]) => names['.street'].on.click({ clientX: x * wide, clientY: y * high, target: {} }),
  };
}
for (const [name] of views) {
  test(`the button leads from print to print, and the file fills up: ${name}`, (t) => {
    const { root, held, next, again, asks, says, found } = street(t, name);
    assert.deepEqual([root.says.has('data-live'), held.hidden, asks.hidden, says()], [true, false, false, 'Pull the lens over the prints.']);
    assert.deepEqual(found(), [false, false, false, false]);
    CLUES.forEach((clue, i) => {
      next.on.click();
      assert.equal(says(), clue.says);
      assert.deepEqual(found(), CLUES.map((_, n) => n <= i));
    });
    assert.equal(next.textContent, 'Look once more');
    again.on.click();
    assert.deepEqual([found(), next.textContent, says()], [[false, false, false, false], 'Follow the prints', 'Pull the lens over the prints.']);
  });
  test(`a print that did not lead to the answer says so, and goes into no file: ${name}`, (t) => {
    const { says, found, touch } = street(t, name);
    touch(spotsOf(VIEWS[name])[OTHER[0].print]);
    assert.equal(says(), OTHER[0].says);
    assert.deepEqual(found(), [false, false, false, false]);
    touch(spotsOf(VIEWS[name])[CLUES[2].print]);
    assert.deepEqual(found(), [false, false, true, false], 'the clues can be found in any order');
    touch([0.05, 0.05]);
    assert.equal(says(), '1 of 4 found.');
  });
}

test('while the lens goes to a print by itself, it finds nothing that it only passes', (t) => {
  for (const [name] of views) {
    const pictures = [];
    const { next, says, found } = street(t, name, pictures);
    next.on.click();
    let many = 0;
    for (let now = performance.now(); pictures.length; now += 16, many++) { assert.deepEqual(found(), [false, false, false, false], name); pictures.shift()(now); }
    assert.ok(many > 40, 'it takes its time');
    assert.deepEqual([found(), says()], [[true, false, false, false], CLUES[0].says]);
  }
});

test('without a script the prints are lit and the whole file is there', () => {
  const page = read('detective/Detective.astro');
  assert.match(page, /data-lens hidden/);
  assert.match(page, /data-asks hidden/);
  // what hides something says that there has to be a script, or what it hides needs one
  for (const [, names, says] of read('detective/detective.css').matchAll(/^([^@{}/][^{}]*)\{([^}]*)\}/gm)) {
    if (/opacity: 0\b|visibility: hidden|display: none/.test(says)) assert.match(names, /\[data-live\]|\[hidden\]/, names.trim());
  }
});

test('the pictures of the street are there, each in both kinds', () => {
  const files = [...views.flatMap(([name]) => [`${name}-dark`, `${name}-seen`]), 'lens'].flatMap((name) => [`${name}.avif`, `${name}.webp`]);
  assert.deepEqual(readdirSync(at('detective/pictures')).sort(), files.sort());
});

test('what asks why is black and white with green, and what goes back in time is blue as the night', async () => {
  const looks = Object.entries(SHOTS).filter(([, { world }]) => JSON.stringify(world) === JSON.stringify(NOIR)).map(([name]) => name);
  assert.deepEqual(looks.sort(), [...FEATURES.filter(({ why, look }) => why && look).map(({ look }) => look), 'marked-why', 'open-why'].sort());
  await Promise.all(Object.entries(SHOTS).map(async ([name, { steps }]) => {
    const files = Array.from({ length: steps }, (_, step) => at(`shots/pictures/${name}-${step}.webp`));
    const { channels: [r, , b] } = await sharp(files[0]).stats();
    if (looks.includes(name)) assert.ok(Math.abs(r.mean - b.mean) < 3, `${name} is not black and white`);
    else assert.ok(b.mean > r.mean + 8, `${name} is not blue`);
    const last = await sharp(files.at(-1)).removeAlpha().raw().toBuffer();
    let [green, amber] = [0, 0];
    for (let i = 0; i < last.length; i += 3) {
      green += last[i + 1] - Math.max(last[i], last[i + 2]) > 60 ? 1 : 0;
      amber += last[i] - last[i + 2] > 120 && last[i] > 200 ? 1 : 0;
    }
    assert.ok(looks.includes(name) ? green > 500 && !amber : !green, `${name}: ${green} points are green, and ${amber} are amber`);
  }));
});
