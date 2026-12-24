/** The reference of foottrace: what `footprint-docs` needs to know about this library and this site. It makes the pages. */
import { createReference, type DoorInfo, type Reference } from 'footprint-docs';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { GUIDES } from '../scripts/repo-docs.mjs';
import { FEATURES, hrefOf } from './by-feature/list.ts';
import { REPOSITORY, SITE } from './site.ts';

/** From where the build starts: `docs-site`. */
const ROOT = '../';
const DATA = `${ROOT}api-docs.json`;
const read = (file: string) => readFileSync(file, 'utf8');

/** The doors of the package, what each one is for, and the names to look at first. */
export const DOORS: readonly DoorInfo[] = [
  { door: 'foottrace', job: 'Read a record: go back, ask why, look forward.', names: ['sliceForKey', 'timeTravel', 'stateAt', 'forwardSliceForKey'] },
  { door: 'foottrace/write', job: 'Write a record from any program.', names: ['EventLog', 'RecordFrame', 'SharedMemory', 'RecordSink'] },
  { door: 'foottrace/cause', job: 'Bounded questions about causes, with evidence and gaps.', names: ['explain', 'createRecordGraph', 'couldHaveChanged'] },
  { door: 'foottrace/metadata', job: 'Questions about a record without its values.', names: ['traceMetadata', 'readTraceMetadata'] },
  { door: 'foottrace/values', job: 'Each repeated value stored once, by its content.', names: ['createValueTable', 'readValueTable'] },
  { door: 'foottrace/prov', job: 'A record as JSON-LD, in the W3C standard for provenance.', names: ['exportProv'] },
  { door: 'foottrace/paths', job: 'The path of a value inside a record.', names: ['pathSegments', 'nativeGet'] },
  { door: 'foottrace/canonical-json', job: 'The same data as the same text, always.', names: ['canonicalizeJson'] },
];

/** `examples/post-execution/prov/01-export.ts` is "Post execution: prov: export". */
const titleOf = (path: string) => path.replace(/\.\w+$/, '').split('/').slice(1).map((part) => part.replace(/^\d+[a-z]?-/, '').replaceAll('-', ' ')).join(': ').replace(/^./, (letter) => letter.toUpperCase());
const guides = () => GUIDES.map(([slug, title, file]) => ({ title: title!, href: `/foottrace/guides/${slug}/`, text: read(ROOT + file) }));
const examples = () =>
  globSync(`${ROOT}examples/**/*.{ts,mjs}`).sort().filter((file) => !/\.(?:d|test)\.ts$/.test(file)).map((file) => {
    const path = file.slice(ROOT.length);
    return { title: titleOf(path), href: `${REPOSITORY}/blob/main/${path}`, text: read(file) };
  });

function load(): Reference {
  if (!existsSync(DATA)) throw new Error('The reference is made from api-docs.json, and there is none. Run `npm run docs` in the root of the repository first.');
  return createReference({
    json: JSON.parse(read(DATA)),
    site: SITE,
    base: '/foottrace/',
    doors: DOORS,
    owners: { main: ['RecordFrame', 'EventLog', 'SharedMemory', 'TimeTravel'], words: { frame: 'RecordFrame', log: 'EventLog', heap: 'SharedMemory', cursor: 'TimeTravel', evidence: 'RunEvidence', table: 'ValueTableWriter', saw: 'ObservationWriter' } },
    features: FEATURES.map((one) => ({ name: one.name, href: hrefOf(one), api: one.api })),
    texts: [{ kind: 'Guides', inWords: true, texts: guides() }, { kind: 'Examples that run', texts: examples() }],
    source: (file, line) => ({ title: `src/${file}, line ${line}`, href: `${REPOSITORY}/blob/main/src/${file}#L${line}` }),
    begin: { title: 'Quick start', href: '/foottrace/getting-started/quick-start/' },
  });
}
let made: Reference | undefined;
/** Read once for a build. */
export const reference = () => (made ??= load());
