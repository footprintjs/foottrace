/** The docs by feature: one list makes the menu, the pages and their cards. These tests hold the list to the library, and the pages to the list. It needs api-docs.json: `npm run docs` in the root. */
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { cardOf, listOf, MOST } from 'footprint-docs';
import { load } from './load.mjs';

const inside = (path) => fileURLToPath(new URL(`../src/${path}`, import.meta.url));
const samples = globSync('*.ts', { cwd: inside('by-feature/samples') }).map((file) => file.replace('.ts', '')).sort();
const [{ FEATURES, hrefOf, shotOf, groundOf }, { featuresIn }, { onRequest }, { reference: made, DOORS }, { region }, ran] = await Promise.all([
  ...['by-feature/list.ts', 'by-feature/menu.ts', 'by-feature/guides.ts', 'reference.ts', 'code.ts'].map((path) => load(`src/${path}`)),
  Promise.all(samples.map(async (name) => [name, (await load(`src/by-feature/samples/${name}.ts`)).answer])),
]);
const reference = made();
const { book, find, uses } = reference;
const cards = FEATURES.map(({ slug, api }) => ({ slug, cards: api.map((one) => cardOf(one, reference)) }));
const optionsOf = ({ first, more }) => [...first, ...more];
const each = (check) => { for (const { slug, cards: all } of cards) for (const card of all) check(card, `${slug}: ${card.name}`); };

// --- the list and the library

test('each card and each option says in a sentence or two what it does', () => {
  let count = 0;
  each((card, where) => {
    for (const { name, line } of [card, ...optionsOf(card)]) {
      count += 1;
      assert.match(line, /[.!?]$/, `${where}, ${name}: “${line}” is no sentence. Write one in the comment of the code, and run \`npm run docs\`.`);
      assert.ok(line.length <= MOST, `${where}, ${name}: “${line}” has ${line.length} letters. The most is ${MOST}, so begin the comment with a shorter sentence.`);
    }
  });
  assert.ok(count > 250);
});

const WALK = ['memory/backtrack.ts', (name) => new RegExp(`const ${name} = options\\?\\.${name} \\?\\? ([\\d_]+)`)];
const FORWARD = ['slice/forwardSliceForKey.ts', WALK[1]];
const EXPLAIN = ['cause/queryBudget.ts', (name) => new RegExp(`^const defaults = .*\\b${name}: ([\\d_]+)`, 'm')];
const METADATA = ['metadata/admission.ts', (name) => new RegExp(`limit\\('${name}', ([\\d_]+),`)];
const PROV = ['prov/options.ts', (name) => new RegExp(`^  ${name}: \\[([\\d_]+), `, 'm')];
/** Where the code has the number that a card gives for an option that is left out. */
const DEFAULTS = {
  'sliceForKey()': [WALK, 'maxDepth', 'maxNodes'],
  'forwardSliceForKey()': [FORWARD, 'maxDepth', 'maxNodes'],
  'explain()': [EXPLAIN, 'maxCalls', 'maxDepth', 'maxEdges', 'maxNodes', 'timeoutMs'],
  'traceMetadata()': [METADATA, 'maxDepth', 'maxEdges', 'maxNodes', 'maxWork'],
  'exportProv()': [PROV, 'maxCommits', 'maxDepth', 'maxFields', 'maxNodes', 'maxOutputBytes', 'maxReads', 'maxRelations', 'maxRows', 'maxStringBytes', 'maxWork'],
};
test('a number that a card gives for an option that is left out is the number of the code', () => {
  const told = {};
  each((card) => { for (const { name, line } of optionsOf(card)) if (/Without it, [\d,]*\d/.test(line)) (told[card.name] ??= {})[name] = Number(/Without it, ([\d,]*\d)/.exec(line)[1].replaceAll(',', '')); });
  const inCode = Object.fromEntries(Object.entries(DEFAULTS).map(([call, [[file, where], ...names]]) => {
    const code = readFileSync(inside(`../../src/lib/${file}`), 'utf8');
    return [call, Object.fromEntries(names.map((name) => [name, Number((where(name).exec(code) ?? assert.fail(`${file} has no ${name}`))[1].replaceAll('_', ''))]))];
  }));
  assert.deepEqual(told, inCode);
});

test('a page has no card twice, and a card no option twice', () => {
  for (const { slug, cards: all } of cards) assert.equal(new Set(all.map(({ name }) => name)).size, all.length, slug);
  each((card, where) => assert.equal(new Set(optionsOf(card).map(({ name }) => name)).size, optionsOf(card).length, where));
});

test('a card begins with few options, and hides none that is needed', () => {
  each(({ first, more }, where) => {
    assert.ok(first.length <= 6, `${where} begins with ${first.length} options. Name the most used ones in \`first\`.`);
    assert.deepEqual(more.filter(({ needed }) => needed).map(({ name }) => name), [], `${where} hides options that nobody can leave out. Name them in \`first\`.`);
  });
});

test('an option that is needed says so, and one that is not does not', () => {
  const needed = (slug, name) => optionsOf(cards.find((one) => one.slug === slug).cards.find((one) => one.name === name)).filter((one) => one.needed).map((one) => one.name);
  assert.deepEqual(needed('ask-why', 'sliceForKey()'), ['commitLog', 'key', 'keysRead']);
  assert.deepEqual(needed('go-back-to-any-moment', 'cursor.jumpTo()'), ['target']);
  assert.deepEqual(needed('find-the-cause', 'createRecordGraph()'), ['address', 'commitLog']);
  assert.deepEqual(needed('go-back-to-any-moment', 'cursor.stateAt()'), []);
  // A reader gets this one, and makes none.
  assert.deepEqual(needed('plain-data', 'CommitBundle'), []);
});

/** What the features leave out, and why. "All names" has every one of them. */
const LEFT_OUT = {
  'a second way to something that a feature has': [
    'causalChain', 'causalChainWithUnchangedWrites', 'formatCausalChain', 'flattenCausalDAG', 'elementProvenance', 'commitValueAtWithBasis', 'findLastWriterWithBasis', 'findCommit', 'findCommits', 'commitStops', 'filterStops', 'createCommitRecordGraph', 'createStoredCommitRecordGraph',
    'EventLog.record', 'EventLog.materialise', 'SharedMemory.getState', 'SharedMemory.getValue', 'SharedMemory.setValue', 'SharedMemory.updateValue', 'SharedMemory.applyPatch', 'SharedMemory.getDefaultValues',
    'TimeTravel.first', 'TimeTravel.last', 'TimeTravel.prev', 'TimeTravel.at', 'TimeTravel.jumpToMark', 'TimeTravel.marks', 'ValueTableWriter.snapshot',
  ],
  'it needs a chart, and somebody who vouches for it': ['couldHaveChanged', 'causalChainWithCouldHaveChanged', 'evaluateSkippedPaths', 'recordEvaluations', 'savedChartDigest', 'classifyEdge'],
  'the guide "Cause and impact" has it: checks that cite an output, numbers beside a cause, and an index in SQLite': [
    'bindSourceLinkWrite', 'bindSourceLinkWrites', 'readSourceLinkRow', 'readServedRow', 'largestDrop', 'mostAffected', 'pathTo', 'openSqliteCommitIndex', 'writeSqliteCommitIndex', 'deleteSqliteCommitIndex',
  ],
  'the guide "Read sources" has it': ['findReadSources', 'findUnchangedWrites', 'createReadSourceRecord', 'decodeReadSourceSnapshot'],
  'the guide "IDs" has it': ['buildAttemptId', 'parseAttemptId', 'buildRuntimeStageId', 'createExecutionCounter', 'idPathSegments', 'isExecutionKey', 'joinPath', 'splitAxis', 'splitStageId', 'stageIdOf', 'subflowSegmentsOf'],
  'errors: the call that throws one tells about it': ['ObservationError', 'RequirementValidationError', 'UnknownVerbError', 'TraceMetadataError', 'ValueTableError', 'ProvExportRefusal', 'CanonicalJsonError'],
  'for a program that reads or writes records of its own kind': [
    'CommitRangeIndex', 'LoopBackEdges', 'applySmartMerge', 'buildCommitIndex', 'commitIndexOf', 'deepEqual', 'deepFreeze', 'freezeRecord', 'serveRecord', 'inferLegacyPhases', 'recordsPhases', 'overlapOf', 'resolveKeysReadSource',
    'isDeniedSegment', 'nativeGet', 'nativeHas', 'normaliseStateKey', 'pathSegments', 'setNestedValue', 'updateNestedValue',
  ],
  'for an engine that writes with frames, as footprintjs does': [
    'RecordFrame.log', 'RecordFrame.state', 'RecordFrame.supportsEvaluations', 'RecordFrame.address', 'RecordFrame.hasStaged', 'RecordFrame.mirror', 'RecordFrame.baseAt', 'RecordFrame.editedKeys', 'RecordFrame.hiddenDerivedOutputs', 'RecordFrame.keep',
    'RecordFrame.noteRead', 'RecordFrame.noteReadAttempt', 'RecordFrame.observeCommit', 'RecordFrame.own', 'RecordFrame.peek', 'RecordFrame.readGlobal', 'RecordFrame.readGlobalTracked', 'RecordFrame.readLive', 'RecordFrame.readWithLocation', 'RecordFrame.readWithSource',
    'RecordFrame.sourceSegment', 'RecordFrame.useAddress', 'RecordFrame.useMirror', 'RecordFrame.wasStaged', 'RecordFrame.writeDerived', 'EventLog.address', 'EventLog.keepsEvidence', 'EventLog.sinkFailures', 'EventLog.capturePosition', 'EventLog.clear',
    'TimeTravel.mountRuntimeStageId', 'TimeTravel.parent', 'TimeTravel.path', 'TimeTravel.sourceCount',
  ],
  'its name says it': ['EventLog.length'],
};
test('each function of the package, and each thing that its frame, log and cursor can do, is on the page of a feature, or left out on purpose', () => {
  const at = (name) => { const { entry, anchor } = find(name); return `${entry.at}#${anchor}`; };
  const shown = new Set(FEATURES.flatMap(({ api }) => api.map(({ call }) => at(call))));
  const pages = new Set([...shown].map((one) => one.split('#')[0]));
  const names = new Set(book.doors.flatMap(({ entries }) => entries.filter((one) => /^(?:functions|classes)$/.test(one.folder) && !pages.has(one.at)).map(({ name }) => name)));
  const membersOf = (name) => (find(name).entry.node.children ?? []).filter((one) => one.name !== 'constructor' && !one.flags?.isPrivate).map((one) => `${name}.${one.name}`);
  const members = ['RecordFrame', 'EventLog', 'SharedMemory', 'TimeTravel', 'ValueTableWriter', 'ObservationWriter'].flatMap(membersOf).filter((name) => !shown.has(at(name)));
  assert.deepEqual([...names, ...members].sort(), Object.values(LEFT_OUT).flat().sort(), 'Give a new name to a feature in src/by-feature/list.ts, or say here why it is left out');
});

test('a name with a card leads back to its feature', () => {
  for (const { api, name, slug } of FEATURES) {
    for (const { call, of = [] } of api) {
      // A method is on the page of its class, and a class can belong to many features.
      for (const one of [call, ...of].filter((name) => !find(name).anchor)) assert.ok(uses(find(one).entry).some(({ links }) => links.some(({ href }) => href === hrefOf({ slug }))), `${one} does not name ${name}`);
    }
  }
});

test('a mistake in the list stops the build', () => {
  assert.throws(() => cardOf({ call: 'noSuchName()' }, reference), /noSuchName/);
  assert.throws(() => cardOf({ call: 'explain()', of: ['ExplainOptions'], first: ['tries'] }, reference), /"explain\(\)" has no option "tries"/);
});

test('the doors of the site are the doors of the package', () => {
  const { exports } = JSON.parse(readFileSync(inside('../../package.json'), 'utf8'));
  assert.deepEqual(DOORS.map(({ door }) => door).sort(), Object.keys(exports).filter((one) => one !== './package.json').map((one) => one.replace('.', 'foottrace')).sort());
  assert.match(listOf(reference), /sliceForKey/);
});

// --- the pages, the menu and the guides

test('a feature has a name of its own, and its address is that name', () => {
  assert.equal(new Set(FEATURES.map(({ slug }) => slug)).size, FEATURES.length);
  for (const { slug, name } of FEATURES) assert.equal(slug, name.toLowerCase().replaceAll(' ', '-'));
});

test('the menu has every feature once, with its colour', () => {
  const groups = [...new Set(FEATURES.map(({ group }) => group))];
  const items = groups.flatMap(featuresIn);
  assert.deepEqual(items.map(({ label, link }) => [label, link]), FEATURES.map(({ name, slug }) => [name, `/features/${slug}/`]));
  items.forEach(({ attrs }, i) => assert.ok(attrs.style.includes(groundOf(FEATURES[i]))));
  assert.equal(new Set(FEATURES.map(groundOf)).size, FEATURES.length);
  const config = readFileSync(inside('../astro.config.mjs'), 'utf8');
  assert.ok(config.includes(`[${groups.map((one) => `'${one}'`).join(', ')}].map((group) => ({ label: group, items: featuresIn(group) }))`), 'The menu in astro.config.mjs has other groups');
});

test('the home page and the page Features have each feature with a picture, and its words', async () => {
  const { CAN } = await load('src/night/can.ts');
  assert.deepEqual(CAN.map(({ href }) => href).sort(), FEATURES.filter(shotOf).map(hrefOf).sort());
  for (const { href, name, what } of CAN) {
    const feature = FEATURES.find((one) => hrefOf(one) === href);
    assert.ok(name.startsWith(feature.name) && what.startsWith(feature.what), name);
  }
});

const { GUIDES } = await import('../scripts/repo-docs.mjs');
const docs = globSync('**/*.{md,mdx}', { cwd: inside('content/docs') }).map((file) => file.replace(/(?:^index|\/index)?\.mdx?$/, ''));
test('each guide belongs to a feature, and each place that a feature names is there', () => {
  const guides = GUIDES.map(([slug]) => `guides/${slug}`);
  const named = FEATURES.flatMap(({ name, deeper }) => { assert.ok(deeper.length, name); return deeper.map(([, path]) => path.replace(/\/?(?:#.*)?$/, '')); });
  for (const id of named) assert.ok(guides.includes(id) || docs.includes(id) || existsSync(inside(`pages/${id}.astro`)), `A feature leads to ${id}, and there is none`);
  assert.deepEqual(guides.filter((id) => !named.includes(id)), []);
});

test('on the page of a guide its feature is marked, and it is the way back', () => {
  const link = (feature) => ({ type: 'link', label: feature.name, href: hrefOf(feature), isCurrent: false, attrs: {} });
  const route = { id: 'guides/time-travel', sidebar: [{ type: 'group', label: 'x', entries: FEATURES.map(link) }], pagination: { prev: undefined, next: undefined } };
  onRequest({ locals: { starlightRoute: route } }, () => {});
  assert.deepEqual(route.sidebar[0].entries.filter(({ attrs }) => attrs['aria-current']).map(({ label }) => label), ['Go back to any moment']);
  assert.equal(route.pagination.prev.label, 'Go back to any moment');
});

// --- the code and what it gave

const told = (name) => Object.fromEntries(ran)[name].lines.join('\n');

test('each feature has a small program, and no program is left over', () => {
  assert.deepEqual(samples, FEATURES.map(({ slug }) => slug).sort());
  for (const [name, { title, lines }] of ran) assert.ok(title && lines.length && lines.every((line) => !/undefined|\[object/.test(line)), name);
});

test('the programs show what their pages say', () => {
  assert.match(told('go-back-to-any-moment'), /changed: \[ 'sled' \]/);
  assert.match(told('ask-why'), /First sled .*\n.*Is there a town\?.*\[control: No town\]\n.*Find the town.* via town.*\n.*Take the list.* via book/);
  assert.match(told('see-why-a-step-ran'), /status: 'collected'[^]*First sled ← No town/);
  assert.match(told('see-where-it-went'), /read by Load the sled[^]*'loaded' set by Load the sled/);
  assert.match(told('follow-one-value'), /@3 write [^]*@4 read/);
  assert.match(told('find-the-cause'), /cause: .*"price#0"[^]*steps on the way: 3\ncomplete \[\]/);
  assert.match(told('write-your-own-record'), /sum: 120/);
  assert.match(told('keep-it-when-the-program-dies'), /complete: false\ncommits: 3/);
  assert.match(told('note-what-others-saw'), /unverified/);
  assert.match(told('plain-data'), /true$/);
  assert.match(told('store-each-value-once'), /reused: false[^]*reused: true[^]*the same text: true/);
  assert.match(told('share-it-without-its-values'), /First sled → sled[^]*complete: false/);
  assert.match(told('hand-it-to-other-tools'), /'prov:wasGeneratedBy'[^]*complete: false\n- /);
  const [, less, more] = /(\d+) instead of (\d+)/.exec(told('store-each-value-once'));
  assert.ok(Number(less) < Number(more));
});

test('a program that a reader copies does not turn "not kept" into "none"', async () => {
  // A writer keeps what was read before each write only when it is asked to.
  const without = (run) => { for (const { trace } of run.record.commitLog) for (const row of trace) delete row.readKeys; };
  const { lines } = (await load('src/by-feature/samples/share-it-without-its-values.ts', { 'night.json': without })).answer;
  assert.match(lines.join('\n'), /reads-unknown/);
});

test('what must stay out of an answer is not in it', () => {
  assert.match(told('keep-secrets-out'), /program: \{ phone: '555-0142' \}\nrecord: {2}\{ phone: 'REDACTED' \}/);
  assert.doesNotMatch(told('share-it-without-its-values'), /North|South|Mia/);
  assert.doesNotMatch(told('hand-it-to-other-tools'), /North|South|Mia/);
});

test('the code on a page is the code that ran, and a reader can copy all of it', () => {
  for (const name of samples) {
    const code = region(readFileSync(inside(`by-feature/samples/${name}.ts`), 'utf8'), 'code');
    assert.match(code, /^import \{[^}]*\} from 'foottrace/, name);
    assert.doesNotMatch(code, /from '\.\.?\//, `${name} shows an import that a reader does not have`);
  }
});
