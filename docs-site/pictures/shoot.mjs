/**
 * Makes the pictures of the pages: node pictures/shoot.mjs [name,name]. It needs Google Chrome, or the path of another one in CHROME.
 * A browser draws every step (shots.ts). What a step changes is cut out of it, so the page can lay it over the first picture.
 * Where it belongs goes into src/shots/shots.json, with the words in the pictures.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import sharp from 'sharp';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const [only] = process.argv.slice(2);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TO = here('../src/shots/pictures/');
const FONTS = 'https://fonts.googleapis.com/css2?family=Inter:wght@600;700;800&family=JetBrains+Mono:wght@600&display=swap';

const { outputFiles } = await build({ entryPoints: [here('shoot.ts')], tsconfig: here('../tsconfig.check.json'), bundle: true, write: false, format: 'esm' });
const page = `<!doctype html><link rel="stylesheet" href="${FONTS}"><script type="module">${outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`;
const drawn = new Map();
let words;
const profile = await mkdtemp(join(tmpdir(), 'shoot-'));
await new Promise((done, failed) => {
  let chrome;
  const server = createServer(async (ask, answer) => {
    const path = ask.url.split('?')[0];
    if (ask.method === 'GET') { answer.setHeader('content-type', 'text/html; charset=utf-8'); return answer.end(path === '/' ? page : ''); }
    const body = Buffer.concat(await Array.fromAsync(ask));
    answer.end();
    if (path.endsWith('.png')) { const [, name] = path.split('/'); drawn.set(name, [...(drawn.get(name) ?? []), body]); return; }
    chrome.kill();
    server.close();
    if (path === '/failed') return failed(new Error(String(body)));
    words = JSON.parse(String(body));
    done();
  }).listen(0, '127.0.0.1', () => {
    chrome = spawn(CHROME, ['--headless=new', '--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/${only ? `?only=${only}` : ''}`], { stdio: 'ignore' });
    chrome.on('error', failed);
  });
});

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
let bytes = 0;
const save = async (name, image) => {
  for (const [kind, how] of [['avif', { quality: 62, effort: 5 }], ['webp', { quality: 84, effort: 5 }]]) bytes += (await image.clone()[kind](how).toFile(`${TO}${name}.${kind}`)).size;
};
await Promise.all([...drawn].map(async ([name, [base, ...steps]]) => {
  const { width, height } = await sharp(base).metadata();
  await save(`${name}-0`, sharp(base).removeAlpha());
  // the colour of the snow at its lower edge: the page goes on with it
  const { channels } = await sharp(base).removeAlpha().extract({ left: 0, top: height - 40, width, height: 40 }).stats();
  const ground = `#${channels.slice(0, 3).map(({ mean }) => Math.round(mean).toString(16).padStart(2, '0')).join('')}`;
  const parts = [];
  for (const [i, step] of steps.entries()) {
    const part = await changed(base, step, width, height);
    await save(`${name}-${i + 1}`, sharp(step).removeAlpha().extract(part));
    parts.push([part.left, part.top, part.width, part.height]);
  }
  list.shots[name] = { size: [width, height], ground, parts };
}));
list.shots = Object.fromEntries(Object.entries(list.shots).sort(([a], [b]) => a.localeCompare(b)));
list.words = words;
await writeFile(here('../src/shots/shots.json'), `${JSON.stringify(list, null, 1).replace(/\[\s+([\d,\s]+?)\s+\]/g, (_, all) => `[${all.replace(/\s+/g, ' ')}]`)}\n`);
await rm(profile, { recursive: true, force: true }).catch(() => {});
console.log(`${drawn.size} pictures, ${[...drawn.values()].flat().length} steps, ${Math.round(bytes / 1024)} KB in all`);
