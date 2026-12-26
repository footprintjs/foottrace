/** Lets a browser draw. It needs Google Chrome, or the path of another one in CHROME. */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FONTS = 'https://fonts.googleapis.com/css2?family=Abril+Fatface&family=Inter:wght@500;600;700;800&family=JetBrains+Mono:wght@600&display=swap';

/** Runs a module of this folder in a browser (send.ts). Returns the pictures that it sends, by their names, and what it says at the end. */
export async function draw(module, query = '') {
  const { outputFiles } = await build({ entryPoints: [here(module)], tsconfig: here('../tsconfig.check.json'), bundle: true, write: false, format: 'esm', loader: { '.svg': 'text' } });
  const page = `<!doctype html><link rel="stylesheet" href="${FONTS}"><script type="module">${outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`;
  const drawn = new Map();
  const profile = await mkdtemp(join(tmpdir(), 'shoot-'));
  const said = await new Promise((done, failed) => {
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
      done(JSON.parse(String(body)));
    }).listen(0, '127.0.0.1', () => {
      chrome = spawn(CHROME, ['--headless=new', '--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/${query}`], { stdio: 'ignore' });
      chrome.on('error', failed);
    });
  });
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  return { drawn, said };
}

/** Writes a picture in the two kinds that the pages use. Returns how many bytes they have. */
export async function save(to, image) {
  const files = await Promise.all([['avif', { quality: 62, effort: 5 }], ['webp', { quality: 84, effort: 5 }]].map(([kind, how]) => image.clone()[kind](how).toFile(`${to}.${kind}`)));
  return files.reduce((all, { size }) => all + size, 0);
}
