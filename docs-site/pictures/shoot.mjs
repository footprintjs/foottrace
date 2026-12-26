/**
 * Makes the pictures of the pages: node pictures/shoot.mjs [name,name].
 * A browser draws every step (shots.ts). What a step changes is cut out of it, so the page can lay it over the first picture.
 * Where it belongs goes into src/shots/shots.json, with the words in the pictures.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { draw, save } from './chrome.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const [only] = process.argv.slice(2);
const TO = here('../src/shots/pictures/');
const { drawn, said: words } = await draw('shoot.ts', only && `?only=${only}`);

/** The part of a step that is not as in the first one, with a small edge around it. */
async function changed(before, after, wide, high) {
  const [a, b] = await Promise.all([before, after].map((one) => sharp(one).removeAlpha().raw().toBuffer()));
  let [left, top, right, bottom] = [wide, high, 0, 0];
  for (let i = 0; i < a.length; i += 3) {
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) < 4) continue;
    const [x, y] = [(i / 3) % wide, Math.floor(i / 3 / wide)];
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  [left, top, right, bottom] = [Math.max(0, left - 8), Math.max(0, top - 8), Math.min(wide, right + 9), Math.min(high, bottom + 9)];
  return { left, top, width: right - left, height: bottom - top };
}
await mkdir(TO, { recursive: true });
const list = only ? JSON.parse(await readFile(here('../src/shots/shots.json'), 'utf8').catch(() => '{"shots":{}}')) : { shots: {} };
const sizes = [];
await Promise.all([...drawn].map(async ([name, [base, ...steps]]) => {
  const { width, height } = await sharp(base).metadata();
  sizes.push(await save(`${TO}${name}-0`, sharp(base).removeAlpha()));
  // the colour of the snow at its lower edge: the page goes on with it
  const edge = await sharp(base).removeAlpha().extract({ left: 0, top: height - 40, width, height: 40 }).png().toBuffer(); // `stats` counts the whole picture, so the edge has to be one
  const { channels } = await sharp(edge).stats();
  const ground = `#${channels.slice(0, 3).map(({ mean }) => Math.round(mean).toString(16).padStart(2, '0')).join('')}`;
  const parts = [];
  for (const [i, step] of steps.entries()) {
    const part = await changed(base, step, width, height);
    sizes.push(await save(`${TO}${name}-${i + 1}`, sharp(step).removeAlpha().extract(part)));
    parts.push([part.left, part.top, part.width, part.height]);
  }
  list.shots[name] = { size: [width, height], ground, parts };
}));
list.shots = Object.fromEntries(Object.entries(list.shots).sort(([a], [b]) => a.localeCompare(b)));
list.words = words;
await writeFile(here('../src/shots/shots.json'), `${JSON.stringify(list, null, 1).replace(/\[\s+([\d,\s]+?)\s+\]/g, (_, all) => `[${all.replace(/\s+/g, ' ')}]`)}\n`);
console.log(`${drawn.size} pictures, ${[...drawn.values()].flat().length} steps, ${Math.round(sizes.reduce((all, size) => all + size, 0) / 1024)} KB in all`);
