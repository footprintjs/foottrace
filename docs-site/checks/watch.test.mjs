/** The parts of the watch: are they drawn as their program says, does the page of notes name them all, and can every word on them be read? From docs-site: npm test */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { PARTS } from '../pictures/rim.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const parts = read('src/watch/parts.css');

test('the drawings are what their program draws', () => {
  assert.deepEqual(readdirSync(new URL('../src/watch/', import.meta.url)).filter((name) => name.endsWith('.svg')).sort(), Object.keys(PARTS).sort());
  for (const [name, svg] of Object.entries(PARTS)) assert.ok(read(`src/watch/${name}`) === svg, `${name} is another drawing: node pictures/rim.mjs`);
  for (const name of Object.keys(PARTS)) assert.ok(parts.includes(`url('./${name}')`), `nothing uses ${name}`);
});

test('the notes name every part, and every part is there', () => {
  const [, table] = read('src/watch/README.md').split('## The parts');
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
/** The names of the colours at night and by day. The day changes only some of them. */
const named = (when) => {
  const blocks = [...`${read('src/styles/custom.css')}\n${parts}`.matchAll(/^:root(\[data-theme='light'\][^{]*)? \{\n([^}]*)\}/gm)].filter(([, day]) => !day || when === 'day');
  return Object.fromEntries(blocks.flatMap(([, , text]) => [...text.matchAll(/^\s*(--[\w-]+): ([^;]+);/gm)].map(([, name, value]) => [name, value])));
};
const colours = (value) => value.match(/#[0-9a-f]{3,6}\b/g) ?? [];
const board = colours(parts.match(/^\.lit,[^}]*linear-gradient\(([^)]*)\)/m)[1]);

for (const when of ['night', 'day']) {
  test(`every word can be read: ${when}`, () => {
    const at = named(when);
    const page = at['--sl-color-bg'];
    const metal = colours(at['--metal']).slice(1, -1); // the letters are never on its two edges
    assert.equal(page, when === 'night' ? '#070d2b' : '#f9faff');
    assert.ok(metal.length === 3 && board.length === 2);
    for (const [letters, grounds] of Object.entries({
      '--ink': [page], '--soft': [page], '--gold': [page], '--sl-color-text': [page], '--sl-color-gray-2': [page], '--sl-color-gray-3': [page],
      '--on-enamel': colours(at['--enamel']), '--on-brass': metal, '--lit': board, '--lit-soft': board,
    })) {
      for (const ground of grounds) {
        const is = contrast(at[letters], ground);
        assert.ok(is >= 4.5, `${letters} (${at[letters]}) on ${ground} is only ${is.toFixed(2)} to 1`);
      }
    }
  });
}
