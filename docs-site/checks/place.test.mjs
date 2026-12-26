/** Who turns the phone stays at the line they were reading: the page has another length then. From docs-site: npm test */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load } from './load.mjs';
import { standIn } from './stand-in.mjs';

const { keepPlace } = await load('src/film/place.ts');
const near = (is, wanted, says) => assert.ok(Math.abs(is - wanted) < 1e-6, `${says}: ${is} and not ${wanted}`);

/** A page with a story, and text below it. `flies`: the story is told in 3D, 15 windows long. Then its picture and words stand still in the window until it is over. */
function longPage(t, { flies = true, starts = 0 } = {}) {
  /** The windows: how wide, how high while the address bar is there, how high without it, and how high the header is. In the low ones the header goes with the page. */
  const [upright, across, low, narrow] = [[390, 740, 844, 96], [844, 340, 390, 52], [844, 240, 240, 52], [620, 240, 240, 52]];
  let [window, y, answer, drawing] = [upright, starts, 0, 300];
  let room = upright[3]; // what the picture leaves for the header. It hears of a turn a little later
  const on = {};
  /** Where everything stands in the page, and how high it is. A text needs more room in a narrow window. */
  const places = () => {
    const [wide, tall] = window;
    const text = (signs) => (signs * 90) / wide;
    const story = flies ? 15 * tall : 100 + text(1200) + drawing;
    const [top, title] = [window[3], window[3] + story + 80];
    const first = title + 48 + 20;
    const cards = first + text(900) + answer + 400; // a drawing that nobody has named is before the cards
    const second = window === upright ? cards + text(1400) + 20 : cards; // in a wide window two cards stand side by side
    return {
      story: [top, story], words: [flies ? Math.min(y + 100, 20 + story - stage.offsetHeight) : 100 + wide / 4, text(1200)], title: [title, 48], first: [first, text(900)],
      card: [cards, text(1400)], other: [second, 90 + text(1100)], inside: [second + 90, text(1100)],
    };
  };
  const has = { story: ['words'], other: ['inside'] };
  const line = (name) => ({
    contains: (other) => other === lines[name] || !!has[name]?.some((one) => other === lines[one]),
    getBoundingClientRect() { if (name === 'hidden') return { top: 0, bottom: 0, height: 0 }; const [top, height] = places()[name]; return { top: top - y, bottom: top + height - y, height }; },
  });
  const lines = Object.fromEntries(['story', 'words', 'title', 'first', 'hidden', 'card', 'other', 'inside'].map((name) => [name, line(name)]));
  const stage = { parentElement: lines.story, get offsetHeight() { return window[2] - room; } };
  const header = () => ({ bottom: window === low || window === narrow ? 52 - y : window[3] });
  const edge = () => Math.max(0, header().bottom);
  standIn(t, {
    document: { documentElement: { get clientWidth() { return window[0]; } }, body: { appendChild: (one) => one }, createElement: () => ({ style: {}, get offsetHeight() { return window[1]; } }) },
    getComputedStyle: () => ({ top: `${room}px` }), addEventListener: (name, act) => { on[name] = act; }, get scrollY() { return y; },
    scrollBy({ top, behavior }) { assert.equal(behavior, 'instant'); y = Math.max(0, y + top); },
  });
  keepPlace({ getBoundingClientRect: header }, Object.values(lines), () => (flies ? stage : null));
  /** How far the page goes until a line is over. The story in 3D is over when its end comes to the end of the window. */
  const way = (name) => places()[name][1] - (flies && name === 'story' ? window[2] - edge() : 0);
  const above = (name) => y + edge() - places()[name][0];
  const scroll = (to) => { y = to; on.scroll(); };
  /** A browser tells first that the window has another size, and then that the page has gone somewhere. */
  const gets = (next) => { window = next; on.resize(); on.scroll(); room = window[3]; };
  return {
    scroll, y: () => y,
    /** How many pixels of a line are above the edge: what is higher is under the header, or outside the window. */
    above,
    gone: (name) => above(name) / way(name),
    /** Goes to where a line has gone this part of its way, or is so many pixels below the edge. */
    read(name, part, below = 0) { scroll(places()[name][0] + part * way(name) - below - edge()); },
    turn(goesFirst) { const next = window === upright ? across : upright; if (goesFirst) { window = next; scroll(y / 2); } gets(next); },
    getsLow() { gets(low); },
    getsNarrow() { gets(narrow); },
    hidesItsBar() { on.resize(); on.scroll(); },
    opens(high) { answer = high; },
    stops() { drawing = 900; }, // without 3D all words of the drawn story are there then
  };
}

test('who turns the phone stays at the line they were reading, and is where they were when they turn it back', (t) => {
  const { gone, read, turn, y } = longPage(t);
  for (const [name, part] of [['story', 0.03], ['story', 0.4], ['story', 0.999], ['story', 1.02], ['title', 0.5], ['first', 0.7], ['card', 0.2], ['inside', 0.6], ['inside', 0.1]]) {
    read(name, part); // and turns it at once: the page may still move
    const before = y();
    turn();
    near(gone(name), part, name);
    assert.ok(Math.abs(y() - before) > 5, `${name}: the page has gone there`);
    turn();
    near(y(), before, `${name}, and back`);
    turn(true);
    near(gone(name), part, `${name}, in a browser that scrolls by itself first`);
    turn();
    near(y(), before, `${name}, and back once more`);
  }
});

test('of two cards side by side it is the first one, and between two lines it is the next one', (t) => {
  const { above, gone, read, turn } = longPage(t);
  turn(); // now the cards stand side by side
  read('card', 0.3);
  turn();
  near(gone('card'), 0.3, 'the first card');
  for (const [name, below] of [['title', 56], ['card', 300]]) { // who came by a link has the title there. Above the card is a drawing, and what is hidden is nowhere
    read(name, 0, below);
    turn();
    near(above(name), -below, `${name}, as far below the header as before`);
  }
});

test('the words of a story that is not told in 3D are lines like all others', (t) => {
  const { gone, read, turn, y } = longPage(t, { flies: false });
  read('words', 0.5);
  const before = y();
  turn();
  near(gone('words'), 0.5, 'its words');
  turn();
  near(y(), before, 'and back');
});

test('a window that only gets lower or narrower keeps the place too, and so does a page that is loaded again', (t) => {
  const { getsLow, getsNarrow, gone, turn, y } = longPage(t, { starts: 11400 });
  const before = gone('first');
  assert.ok(before > 0.1 && before < 0.9);
  turn(); // nobody has scrolled yet
  near(gone('first'), before, 'loaded again');
  const high = y();
  getsLow();
  near(gone('first'), before, 'lower');
  assert.ok(high - y() > 1000, 'the story is shorter now');
  getsNarrow();
  near(gone('first'), before, 'narrower');
});

test('at the top of the page nothing moves, whatever the first line does', (t) => {
  for (const flies of [true, false]) {
    const { scroll, turn, y } = longPage(t, { flies });
    for (let i = 0; i < 4; i++) { turn(i > 1); assert.equal(y(), 0); }
    scroll(400);
    scroll(0);
    turn();
    assert.equal(y(), 0);
  }
});

test('the page never moves by itself when nobody has turned the phone', (t) => {
  for (const flies of [true, false]) {
    const { hidesItsBar, opens, read, scroll, stops, y } = longPage(t, { flies });
    for (const [name, part] of [['story', 0.3], ['card', 0.8]]) {
      read(name, part);
      for (const does of [() => opens(300), stops, () => opens(0)]) { // an answer opens, the pictures stop: everything below goes somewhere else
        does();
        for (const by of [120, 40, 0]) {
          scroll(y() + by);
          const before = y();
          hidesItsBar();
          assert.equal(y(), before, name);
        }
      }
    }
  }
});

test('the home page gives all its lines, and its film as one piece only while it is told in 3D', () => {
  const film = readFileSync(new URL('../src/clock/Film.astro', import.meta.url), 'utf8');
  assert.match(film, /keepPlace\(document\.querySelector\('header'\)!, document\.querySelectorAll\('main :is\(\[data-film\], h1, h2, h3, p, li, dt, dd, table, pre, img\)'\), \(\) => \(root\?\.classList\.contains\('is-live'\) \? stage! : null\)\);/);
  assert.match(film, /const stage = root\?\.querySelector<HTMLElement>\('\.stage'\);/);
});
