/** Makes the pictures of the detective: node pictures/detective.mjs. What they are is in detective.ts. */
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { draw, save } from './chrome.mjs';

const TO = fileURLToPath(new URL('../src/detective/pictures/', import.meta.url));
const { drawn } = await draw('detective.ts');
await mkdir(TO, { recursive: true });
const sizes = await Promise.all([...drawn].map(async ([name, [image]]) => [name, Math.round((await save(TO + name, sharp(image))) / 1024)]));
console.log('KB, both kinds together:', Object.fromEntries(sizes));
