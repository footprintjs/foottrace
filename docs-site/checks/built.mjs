/** Does every link on the finished site lead somewhere, does every dark page say that it is one, can every table be read on a phone, and does what moves with the page still move? After a build: node checks/built.mjs */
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
// A page that is always dark says so in its head, for its header, its footer and the first moment (src/parts/README.md).
let nights = 0;
for (const [page, text] of html) {
  const isNight = /<[^>]+\sdata-night[\s=>]/.test(text) || /<div class="(?:[^"]* )?feature[" ]/.test(text);
  const says = /<meta name="color-scheme" content="dark"[^>]*>/.test(text.slice(0, text.indexOf('</head>')));
  nights += isNight;
  if (isNight !== says) wrong.push(`${page}: it is ${isNight ? '' : 'not '}always dark, and its head ${says ? 'says so' : 'does not say so'}`);
}
if (nights < 19) wrong.push(`only ${nights} pages are always dark`);
const tables = { pairs: 0, stacks: 0 };
for (const [page, text] of html) {
  for (const [table, kind] of text.matchAll(/<table class="(pairs|stacks)".*?<\/table>/gs)) {
    tables[kind] += 1;
    const cells = table.match(/<td\b[^>]*>/g) ?? [];
    const good = kind === 'stacks' ? / role="cell" data-column="[^"]+"/ : / role="cell"/;
    const bad = cells.filter((cell) => !good.test(cell)).length;
    if (bad || !cells.length) wrong.push(`${page}: ${bad} of ${cells.length} values in a table (${kind}) do not say what they are`);
  }
}
if (tables.pairs < 4 || tables.stacks < 9) wrong.push(`only ${tables.pairs} + ${tables.stacks} tables make room on a phone`);
// What moves while somebody scrolls names its timeline in a declaration of its own. A tool that writes it into `animation` makes a rule that no browser reads.
const sheets = [...readdirSync(join(DIST, '_astro')).filter((file) => file.endsWith('.css')).map((file) => readFileSync(join(DIST, '_astro', file), 'utf8')), ...new Set([...html.values()].flatMap((text) => text.match(/<style\b[^>]*>.*?<\/style>/gs) ?? []))].join('\n');
const timelines = new Set([...sheets.matchAll(/[{;]\s*animation-timeline:\s*([^;}]+)/g)].map(([, name]) => name));
for (const [rule] of sheets.matchAll(/[{;]\s*animation:[^;}]*(?:scroll\(|view\(|\s--)[^;}]*/g)) wrong.push(`no browser reads this: ${rule.slice(1)}`);
if (timelines.size < 3) wrong.push(`only ${timelines.size} things move with the page`);
if (pages.length < 16) wrong.push(`only ${pages.length} pages`);
console.log(`${pages.length} pages, ${links} links to the site itself${wrong.length ? '' : ', all of them good'}`);
if (wrong.length) { console.error([...new Set(wrong)].join('\n')); process.exitCode = 1; }
