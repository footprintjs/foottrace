/** Makes the pictures of the clock: node pictures/clock.mjs. What they are is in clock.ts. */
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { draw, save } from './chrome.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const TO = here('../src/clock/pictures/');
const { drawn } = await draw('clock.ts');
const [card] = drawn.get('card');
drawn.delete('card');
await sharp(card).removeAlpha().jpeg({ quality: 86, mozjpeg: true }).toFile(here('../public/card.jpg'));
await mkdir(TO, { recursive: true });
const sizes = await Promise.all([...drawn].map(async ([name, [image]]) => [name, Math.round((await save(TO + name, sharp(image))) / 1024)]));
console.log('KB, both kinds together:', Object.fromEntries(sizes));
