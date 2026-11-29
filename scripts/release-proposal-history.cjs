'use strict';
const { validSha, sameRepo } = require('./release-control.cjs');
const { treeOid, gitObject, prepareRelease } = require('./release-prepare.cjs');

const rules = Object.freeze([Object.freeze({
  repository: Object.freeze({ id: 1412256080, full_name: 'footprintjs/foottrace' }),
  pr: 134,
  head: 'ef26800ce248dc179e9cf7a1af501de5407615b8',
  base: '0df39508ce46ccfb70a7953e47c27129adb58ea8',
  predecessor: 'e7fb96b4b01c6bda1919462f561c494d4140da24',
  fromVersion: '3.2.0',
  version: '3.3.0',
  disposition: 'retain',
  replacement: false,
})]);

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

const parents = (commit) => commit.parents.map(({ sha }) => sha);

function ruleFor(repository) {
  return rules.find((rule) => sameRepo(repository, rule.repository));
}

// The retained ref may carry superseded history. Only a protected-main policy
// can decide whether that history can become reachable from main.
async function historyDisposition(rule, isAncestor, main, retained = main) {
  if (!rule) return 'normal';
  const onMain = await isAncestor(rule.head, main);
  const onRef = retained === main ? onMain : await isAncestor(rule.head, retained);
  if (!onMain && !onRef) return 'normal';
  if (rule.disposition === 'retain') return 'normal';
  if (rule.disposition === 'exclude' && !onMain) return 'squash-only';
  fail('proposal-history-disposition');
}

function replacementAllowed(rule, retained, fromVersion, version) {
  return rule?.replacement === true &&
    ['retain', 'exclude'].includes(rule.disposition) &&
    rule.head === retained.head.sha && rule.pr === retained.open?.number &&
    rule.fromVersion === fromVersion && rule.version === version;
}

async function requireNeutral(prove, expectedTree, left, right, inventory) {
  if (typeof prove !== 'function') fail('proposal-merge-proof');
  if (inventory && treeOid(inventory) !== expectedTree) fail('proposal-merge-proof');
  const tree = await prove({ left, right, inventory });
  if (tree !== expectedTree) fail('proposal-merge-proof');
}

// Determine which commit carries the release bytes, then identify its actual
// base. A main commit may itself be a merge and must not be read as an anchor.
async function readLayout(view, head, isBase, prove) {
  const tips = parents(head);
  if (tips.length === 2) {
    const ordinary = await view.commit(tips[0]), basis = parents(ordinary);
    if (basis.length !== 1 || ordinary.tree.sha !== head.tree.sha || !(await isBase(basis[0])))
      fail('proposal-head');
    await requireNeutral(prove, head.tree.sha, ordinary.sha, tips[1]);
    return { kind: 'replacement', base: basis[0], retained: tips[1] };
  }
  if (tips.length !== 1) fail('proposal-head');
  if (await isBase(tips[0])) return { kind: 'ordinary', base: tips[0] };
  const anchor = await view.commit(tips[0]), sides = parents(anchor);
  if (sides.length !== 2 || !(await isBase(sides[0]))) fail('proposal-base-moved');
  if ((await view.commit(sides[0])).tree.sha !== anchor.tree.sha) fail('proposal-head');
  await requireNeutral(prove, anchor.tree.sha, sides[0], sides[1]);
  return { kind: 'anchor', base: sides[0], retained: sides[1] };
}

// The tree a NEXT proposal must hold: the source inventory plus the prepared release.
function proposalInventory(inventory, prepared) {
  const candidate = new Map(inventory);
  for (const [path, text] of Object.entries(prepared.updates)) {
    const bytes = Buffer.from(text);
    candidate.set(path, { bytes, mode: '100644', sha: gitObject('blob', bytes) });
  }
  for (const path of prepared.deletions) candidate.delete(path);
  return candidate;
}
const proposalTree = (inventory, prepared) => treeOid(proposalInventory(inventory, prepared));
const MAX_PROPOSAL_GENERATIONS = 8;

// Reconstruct each retained generation on its own accounted base. Only the
// selected and explicitly authorized legacy head may be replacement history.
async function qualifyNext({ head, main, view, listed, exactBase, isAncestor, rule, prove, readBasis, readPredecessor }) {
  const onMain = (sha) => isAncestor(sha, main);
  const originalBase = (sha) => exactBase === undefined ? onMain(sha) : sha === exactBase;
  let node = head, selected, published;

  for (let depth = 0; depth <= MAX_PROPOSAL_GENERATIONS; depth++) {
    if (listed?.some((p) => p.head?.sha === node.sha)) fail('proposal-existing');
    const legacy = depth > 0 && node.sha === rule?.head &&
      rule.replacement === true && ['retain', 'exclude'].includes(rule.disposition);
    const layout = legacy
      ? { kind: 'legacy-input', base: rule.base, retained: rule.predecessor }
      : await readLayout(view, node, depth === 0 ? originalBase : onMain, prove);
    const basis = await readBasis(layout.base), fromVersion = basis.pkg.version;
    if (legacy && (node.parents.length !== 2 || node.parents[0].sha !== layout.base ||
      node.parents[1].sha !== layout.retained || fromVersion !== rule.fromVersion)) fail('proposal-head');
    let prepared;
    try {
      prepared = prepareRelease({ files: basis.files, fragments: basis.fragments, date: basis.date });
    } catch {
      fail('proposal-head');
    }
    if (proposalTree(basis.inventory, prepared) !== node.tree.sha || (legacy && prepared.version !== rule.version))
      fail('proposal-head');
    const predecessor = await readPredecessor(layout.base, fromVersion);
    if (!selected) {
      selected = { ...layout, version: prepared.version, fromVersion };
      published = predecessor;
    } else if (predecessor.head !== published.head || fromVersion !== selected.fromVersion ||
      prepared.version !== selected.version) fail('proposal-base-moved');
    if (layout.kind === 'ordinary') {
      if (!(await isAncestor(predecessor.head, layout.base))) fail('recovery-ancestry');
      return selected;
    }
    if (layout.kind === 'anchor' || legacy) {
      if (layout.retained !== predecessor.head || (!legacy && await isAncestor(predecessor.head, layout.base)))
        fail('proposal-head');
      return selected;
    }
    node = await view.commit(layout.retained);
  }
  fail('proposal-base-moved');
}

async function planTopology({ base, baseTree, retained, replacing, isAncestor, prove, inventory }) {
  if (await isAncestor(retained, base)) return 'ordinary';
  if (replacing) {
    await requireNeutral(prove, treeOid(inventory), base, retained, inventory);
    return 'replacement';
  }
  await requireNeutral(prove, baseTree, base, retained);
  return 'anchor';
}

function requireLanding({ landing, head, layout, method }) {
  if (landing.tree.sha !== head.tree.sha || !validSha(layout.base)) fail('proposal-landing');
  const landed = parents(landing);
  const squash = landed.length === 1 && landed[0] === layout.base && landing.sha !== head.sha;
  const normal = landed.length === 2 && landed[0] === layout.base && landed[1] === head.sha;
  if (!squash && (!normal || method === 'squash-only')) fail('proposal-landing');
}

module.exports = {
  ruleFor, historyDisposition, replacementAllowed, readLayout, planTopology, requireLanding,
  proposalInventory, proposalTree, qualifyNext,
};
