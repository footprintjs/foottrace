/** The parts of the clock tower: are they drawn as their program says, does the page of notes name them all, and can every word on them be read? From docs-site: npm test */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { PARTS } from '../pictures/rim.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const parts = read('src/parts/parts.css');

test('the drawings are what their program draws', () => {
  assert.deepEqual(readdirSync(new URL('../src/parts/', import.meta.url)).filter((name) => name.endsWith('.svg')).sort(), Object.keys(PARTS).sort());
  for (const [name, svg] of Object.entries(PARTS)) assert.ok(read(`src/parts/${name}`) === svg, `${name} is another drawing: node pictures/rim.mjs`);
  for (const name of Object.keys(PARTS)) assert.ok(parts.includes(`url('./${name}')`), `nothing uses ${name}`);
});

test('a button and a box are plain: none of them has a pattern on it', () => {
  for (const name of readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((name) => /\.(css|astro)$/.test(name))) assert.doesNotMatch(read(`src/${name}`), /--grain|grain\.webp/, name);
  for (const [, name, value] of `${parts}\n${read('src/night/night.css')}`.matchAll(/^\s*(--(?:enamel|panel|night)|background): ([^;]+);/gm)) if (/enamel|panel|night/.test(name + value)) assert.doesNotMatch(value, /url\(|repeating/, `${name}: ${value}`);
});

test('the notes name every part, and every part is there', () => {
  const [, table] = read('src/parts/README.md').split('## The parts');
  const named = [...table.split('## The files')[0].matchAll(/^\| `\.([a-z]+)`/gm)].map(([, name]) => name);
  const drawn = [...parts.matchAll(/^\.([a-z]+)(?![\w-])/gm)].map(([, name]) => name).filter((name) => name !== 'feature'); // that one is a page
  assert.deepEqual([...new Set(drawn)].sort(), [...named].sort());
  const pages = readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((name) => /\.(astro|mdx)$/.test(name)).map((name) => read(`src/${name}`)).join('\n');
  for (const name of named) assert.match(pages, new RegExp(`class(?:Name|:list)?=[^>]*\\b${name}\\b`), `no page uses .${name}`);
});

test('no ornament moves without an end', () => {
  for (const name of readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((name) => /\.(css|astro)$/.test(name))) assert.doesNotMatch(read(`src/${name}`), /animation[^;]*\binfinite\b/, name);
});

// ---- Can it be read? As the rules for the web count it: 4.5 to 1 for letters of this size.
const light = (hex) => {
  const full = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c) : hex.slice(1).match(/../g);
  const [r, g, b] = full.map((c) => parseInt(c, 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (one, other) => { const [high, low] = [light(one), light(other)].sort((a, b) => b - a); return (high + 0.05) / (low + 0.05); };
const tokens = (text) => Object.fromEntries([...text.matchAll(/^\s*(--[\w-]+): ([^;]+);/gm)].map(([, name, value]) => [name, value]));
/** The names of the colours at night and by day. The day changes only some of them. */
const named = (when) => {
  const blocks = [...`${read('src/styles/custom.css')}\n${parts}`.matchAll(/^:root(\[data-theme='light'\][^{]*)? \{\n([^}]*)\}/gm)].filter(([, day]) => !day || when === 'day');
  return Object.assign({}, ...blocks.map(([, , text]) => tokens(text)));
};
/** Each of these inks on each of these grounds. */
const reads = (at, pairs) => {
  for (const [letters, grounds] of Object.entries(pairs)) {
    assert.ok(grounds.length, letters);
    for (const ground of grounds) {
      const is = contrast(at[letters], ground);
      assert.ok(is >= 4.5, `${letters} (${at[letters]}) on ${ground} is only ${is.toFixed(2)} to 1`);
    }
  }
};
const colours = (value) => value.match(/#[0-9a-f]{3,6}\b/g) ?? [];
const [, paper] = parts.match(/^\.paper \{\n([^}]*)\}/m);
const board = colours(parts.match(/^\.lit,[^}]*linear-gradient\(([^)]*)\)/m)[1]);

for (const when of ['night', 'day']) {
  test(`every word can be read: ${when}`, () => {
    const at = named(when);
    const page = at['--sl-color-bg'];
    const metal = colours(at['--metal']).slice(1, -1); // the letters are never on its two edges
    assert.equal(page, when === 'night' ? '#0b1324' : '#f7f5f0');
    assert.ok(metal.length === 3 && board.length === 2);
    reads(at, {
      '--ink': [page], '--soft': [page], '--gold': [page], '--sl-color-text': [page], '--sl-color-gray-2': [page], '--sl-color-gray-3': [page],
      '--on-panel': colours(at['--panel']), '--on-enamel': colours(at['--enamel']), '--on-brass': metal, '--lit': board, '--lit-soft': board,
    });
  });
}

const noir = read('src/detective/noir.css');
const sheets = { 'by the clock': paper, 'of the detective': noir.match(/^\.noir \.paper \{\n([^}]*)\}/m)[1] };
for (const [whose, text] of Object.entries(sheets)) {
  test(`every word on paper can be read: ${whose}`, () => {
    const ground = colours(text.match(/background: ([^;]+);/)[1]);
    assert.equal(ground.length, 2);
    reads(tokens(text), { '--ink': ground, '--soft': ground, '--gold': ground });
    // no letters: the print of a clue, and the line below it
    if (whose === 'of the detective') for (const one of ground) assert.ok(contrast(tokens(noir)['--found-ink'], one) >= 3);
  });
}

test('every word in black and white can be read', () => {
  const [, part] = noir.match(/^\.noir,\n[^{]*\{\n([^}]*)\}/m);
  const [, whole] = noir.match(/\{\n([^}]*--sl-color-white[^}]*)\}/);
  const at = { ...tokens(part), ...tokens(whole) };
  const [page, board] = [at['--night'], '#050506'];
  assert.deepEqual([page, at['--sl-color-bg']], [board, board]);
  assert.ok(noir.includes(`{\n  background: ${board};\n  box-shadow: none;\n}`), 'what was true is on black');
  const grey = colours(at['--plate']);
  reads(at, {
    '--ink': [page, ...grey], '--soft': [page, ...grey], '--gold': [page], '--found': [page, ...grey], '--sl-color-text': [page, ...grey], '--sl-color-gray-2': [page], '--sl-color-gray-3': [page],
    '--on-panel': colours(at['--panel']), '--on-enamel': colours(at['--enamel']), '--on-brass': colours(at['--metal']), '--lit-soft': [board],
  });
  reads(tokens(noir.match(/\.astro-code \{\n([^}]*)\}/)[1]), Object.fromEntries(['foreground', 'token-comment', 'token-keyword', 'token-punctuation'].map((name) => [`--astro-code-${name}`, grey])));
});

test('the logo stands on every page, so no page has a style for the names of its parts', () => {
  const names = [...read('public/logo.svg').matchAll(/class="([^"]+)"/g)].flatMap(([, all]) => all.split(' '));
  assert.ok(names.length);
  for (const file of readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((name) => name.endsWith('.css'))) for (const name of names) assert.doesNotMatch(read(`src/${file}`), new RegExp(`(?:^|[,}])\\s*\\.${name}(?![\\w-])`, 'm'), `${file} says how every .${name} looks, and the logo has one too`);
});

test('the logo is a foot with a clock and a lens, and the lens hangs from the middle of the clock', () => {
  for (const file of ['logo.svg', 'favicon.svg']) {
    const svg = read(`public/${file}`);
    assert.match(svg, /<title>foottrace<\/title>/);
    const [toes, lens] = [/<g fill="#ffc700">(.*?)<\/g>/s, /<g class="lens">(.*?)<\/g>/s].map((part) => part.exec(svg)[1]);
    assert.equal(toes.match(/<circle/g).length, 5);
    const [, x, y] = /<circle cx="([\d.]+)" cy="([\d.]+)" r="[\d.]+" fill="#fff4da"/.exec(svg);
    assert.ok(lens.includes(`<circle cx="${x}" cy="${y}"`), `${file}: it hangs from another place`);
    // the header lets it swing around the same place
    if (file === 'logo.svg') assert.ok(read('src/parts/HeaderLogo.astro').includes(`transform-origin: ${x}px ${y}px;`));
  }
});
