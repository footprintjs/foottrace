/** Does every link on the finished site lead somewhere, and can every table be read on a phone? After a build: node checks/built.mjs */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const BASE = '/foottrace/';
const pages = readdirSync(DIST, { recursive: true }).filter((file) => file.endsWith('.html'));
const html = new Map(pages.map((page) => [page, readFileSync(join(DIST, page), 'utf8')]));
const ids = new Map([...html].map(([page, text]) => [page, new Set([...text.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id))]));
const wrong = [];
let links = 0;
for (const [page, text] of html) {
  for (const [, raw] of text.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    if (/^(https?:|mailto:|data:|\/\/)/.test(raw)) continue;
    links += 1;
    const [path, anchor] = decodeURI(raw.replaceAll('&amp;', '&')).split('#');
    if (path.startsWith('/') && !path.startsWith(BASE)) { wrong.push(`${page}: ${raw} is outside of ${BASE}`); continue; }
    const target = !path ? page : normalize(path.startsWith('/') ? path.slice(BASE.length) || '.' : join(dirname(page), path));
    const file = [target, join(target, 'index.html')].find((name) => name.endsWith('.html') ? html.has(name) : existsSync(join(DIST, name)) && !html.has(join(name, 'index.html')));
    if (!file) wrong.push(`${page}: ${raw} leads nowhere`);
    else if (anchor && !ids.get(file)?.has(anchor)) wrong.push(`${page}: ${raw} has no such place on its page`);
  }
}
let cards = 0;
for (const [page, text] of html) {
  for (const [table] of text.matchAll(/<table class="stacks".*?<\/table>/gs)) {
    cards += 1;
    const [cells, named] = [table.match(/<td\b/g), table.match(/<td role="cell" data-column="[^"]+"/g)].map((found) => found?.length ?? 0);
    if (cells !== named) wrong.push(`${page}: ${cells - named} of ${cells} values do not name their column`);
  }
}
if (cards < 7) wrong.push(`only ${cards} tables turn into cards on a phone`);
if (pages.length < 16) wrong.push(`only ${pages.length} pages`);
console.log(`${pages.length} pages, ${links} links to the site itself${wrong.length ? '' : ', all of them good'}`);
if (wrong.length) { console.error([...new Set(wrong)].join('\n')); process.exitCode = 1; }
