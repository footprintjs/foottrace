/** Loads a module of the site. As on the site, `foottrace` is the source of this repository and not a published copy. */
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/** One file with everything in it. `changes` can make a saved run say something else: `{ 'night.json': (run) => { … } }`. */
export async function bundle(path, changes = {}) {
  const files = {
    name: 'files',
    setup({ onLoad, onResolve }) {
      onResolve({ filter: /\?raw$/ }, ({ path: file, resolveDir }) => ({ path: `${resolveDir}/${file.slice(0, -4)}`, namespace: 'raw' }));
      // It looks for the guides from its own place, so it stays there.
      onResolve({ filter: /repo-docs\.mjs$/ }, ({ path: file, resolveDir }) => ({ path: pathToFileURL(resolve(resolveDir, file)).href, external: true }));
      onLoad({ filter: /./, namespace: 'raw' }, async ({ path: file }) => ({ contents: await readFile(file, 'utf8'), loader: 'text' }));
      onLoad({ filter: /\.json$/ }, async ({ path: file }) => {
        const data = JSON.parse(await readFile(file, 'utf8'));
        changes[basename(file)]?.(data);
        return { contents: JSON.stringify(data), loader: 'json' };
      });
    },
  };
  const { outputFiles } = await build({ entryPoints: [here(`../${path}`)], tsconfig: here('../tsconfig.check.json'), plugins: [files], bundle: true, write: false, format: 'esm', platform: 'node' });
  return outputFiles[0].text;
}
export const load = async (path, changes) => import(`data:text/javascript;base64,${Buffer.from(await bundle(path, changes)).toString('base64')}`);
