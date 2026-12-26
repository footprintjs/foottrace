/** Who turns the phone stays at the line they were reading: the page has another length then. From docs-site: npm test */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load } from './load.mjs';
import { standIn } from './stand-in.mjs';

const { keepPlace } = await load('src/film/place.ts');
const near = (is, wanted, says) => assert.ok(Math.abs(is - wanted) < 1e-6, `${says}: ${is} and not ${wanted}`);

/** A page with a story of 15 windows, and text below it. In a wide window two cards stand side by side, and the header does not stay at the top. */
function longPage(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let [wide, tall, y, bar, opened] = [390, 844, 0, 0, 0];
  const on = {};
  const page = { get clientWidth() { return wide; } };
  /** Where everything stands in the page, and how high it is. A text needs more room in a narrow window. */
  const places = () => {
    const text = (signs) => (signs * 90) / wide;
    const [title, first, answer] = [60 + 15 * tall + 80, 48, text(900)];
    const cards = title + first + 20 + answer + opened + 400; // a drawing that nobody has named is before the cards
    const second = wide > tall ? cards : cards + text(1400) + 20;
    return { story: [60, 15 * tall], title: [title, first], first: [title + first + 20, answer], card: [cards, text(1400)], other: [second, 90 + text(1100)], inside: [second + 90, text(1100)] };
  };
  const line = (name) => ({
    name, contains: (other) => other.name === name || (name === 'other' && other.name === 'inside'), get offsetHeight() { return places()[name][1]; },
    getBoundingClientRect() { if (name === 'hidden') return { top: 0, bottom: 0, height: 0 }; const [top, height] = places()[name]; return { top: top - y, bottom: top + height - y, height }; },
  });
  const header = () => ({ bottom: wide > tall ? 60 - y : 60 });
  const edge = () => Math.max(0, header().bottom);
  /** How far the page goes until a line is over. The story is over when its end comes into the window. */
  const way = (name) => places()[name][1] - (name === 'story' ? tall + bar - edge() : 0);
  standIn(t, { document: { documentElement: page }, get innerHeight() { return tall + bar; }, addEventListener: (name, act) => { on[name] = act; }, scrollBy: ({ top }) => { y += top; } });
  keepPlace({ getBoundingClientRect: header }, line('story'), ['title', 'first', 'hidden', 'card', 'other', 'inside'].map(line));
  const scroll = (to) => { y = to; on.scroll(); };
  const above = (name) => y + edge() - places()[name][0];
  return {
    scroll, y: () => y,
    /** How many pixels of a line are above the edge: what is higher is under the header, or outside the window. */
    above,
    gone: (name) => above(name) / way(name),
    /** Goes to where a line has gone this part of its way, or is so many pixels below the edge, and stays there for a moment. */
    read(name, part, below = 0) { y = 9999; scroll(places()[name][0] + part * way(name) - below - edge()); t.mock.timers.tick(200); },
    turn(scrollsFirst) { [wide, tall] = [tall, wide]; if (scrollsFirst) scroll(y / 2); on.resize(); },
    hidesItsBar(by) { bar = by; on.resize(); },
    opens(high) { opened = high; },
  };
}

test('who turns the phone stays at the line they were reading', (t) => {
  const { gone, read, turn, y } = longPage(t);
  turn();
  assert.equal(y(), 0, 'at the top nothing changes');
  turn();
  for (const [name, part] of [['story', 0], ['story', 0.4], ['story', 0.999], ['story', 1.02], ['title', 0.5], ['first', 0.7], ['card', 0.2], ['inside', 0.6]]) {
    read(name, part);
    const before = y();
    turn();
    near(gone(name), part, name);
    assert.ok(name === 'story' && !part ? y() === before : Math.abs(y() - before) > 5, `${name}: the page has gone there`);
    turn();
    near(y(), before, `${name}, and back`);
    turn(true);
    near(gone(name), part, `${name}, in a browser that scrolls by itself first`);
    turn();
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

test('the page never jumps because a phone hides its address bar', (t) => {
  const { hidesItsBar, opens, read, scroll, y } = longPage(t);
  read('card', 0.8);
  opens(300); // somebody opens an answer: everything below it goes down
  for (const [by, bar] of [[120, 90], [40, 0]]) {
    scroll(y() + by);
    const before = y();
    hidesItsBar(bar);
    assert.equal(y(), before);
  }
});

test('the home page keeps the place in its film, and in all that can be read below it', () => {
  const film = readFileSync(new URL('../src/clock/Film.astro', import.meta.url), 'utf8');
  assert.match(film, /if \(root\) keepPlace\(document\.querySelector\('header'\)!, root, \[\.\.\.document\.querySelectorAll\('main :is\([a-z0-9, ]+\)'\)\]\.filter\(\(line\) => !root\.contains\(line\)\)\);/);
});
