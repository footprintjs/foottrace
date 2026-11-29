import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { proposalApiFixture } from './helpers.mjs';
import { rcFixture } from './rc-fixture.mjs';

const require = createRequire(import.meta.url);
const app = require('../../scripts/release-github.cjs');
const policy = require('../../scripts/release-proposal-history.cjs');

const writes = (f) => f.calls.filter((call) => call.method !== 'GET');
const queue = '---\ntype: fixed\nbump: patch\n---\n\n- Another release.\n';

async function propose(f) {
  const plan = await app.plan(f.api, f.context, f.options);
  const payload = await app.prepareProposal(f.api, f.context, plan, f.options);
  return app.writeProposal(f.api, f.context, payload, plan, f.options);
}

async function legacy(disposition, replacement = true) {
  const f = proposalApiFixture();
  const pinned = await app.plan(f.api, f.context, f.options);
  const { prepared } = await app.prepareProposal(f.api, f.context, pinned, f.options);
  const inventory = new Map(f.trees.get(f.commits.get(f.context.sha).tree.sha));
  for (const [path, row] of f.makeInventory(prepared.updates)) inventory.set(path, row);
  for (const path of prepared.deletions) inventory.delete(path);
  const old = f.addCommit(inventory, [f.context.sha, f.originalHead]);
  f.tip = old;
  const pr = { ...f.originalPR, id: 1134, number: 134, state: 'open', merged: false, merged_at: null,
    merge_commit_sha: null, base: { ...f.originalPR.base, sha: f.context.sha }, head: { ...f.originalPR.head, sha: old } };
  f.pulls.push(pr);
  f.options.historyRule = { repository: f.repository, pr: 134, head: old, base: f.context.sha,
    predecessor: f.originalHead, fromVersion: '1.8.0', version: pinned.version, disposition, replacement };
  return { f, pr, old };
}

function approve(f, pr) {
  const user = { id: 9, type: 'User', login: 'fixture-maintainer' };
  pr.reviews = [{ id: 1, state: 'APPROVED', commit_id: pr.head.sha, user }];
  const original = f.api;
  f.api = async (method, route, body) => {
    if (route === '/apps/release-app') return { data: { slug: 'release-app', client_id: f.options.settings.clientId } };
    if (route.endsWith('/collaborators/fixture-maintainer/permission')) return { data: { user, permission: 'write' } };
    return original(method, route, body);
  };
}

const collect = (f) => app.collectAuthority(f.api, f.context, f.options.settings, f.options);

test('ordinary rollover puts the prepared delta on one parent', async () => {
  const f = proposalApiFixture();
  const result = await propose(f);
  assert.deepEqual(f.commits.get(result.head).parents, [{ sha: f.context.sha }]);
  assert.notEqual(result.tree, f.commits.get(f.context.sha).tree.sha);
  assert.equal(writes(f).find((c) => c.method === 'PATCH').body.force, false);
});

test('a published squash predecessor needs a neutral anchor before the release delta', async () => {
  const f = proposalApiFixture();
  const first = await propose(f);
  f.publish(f.merge(true));
  f.advance((map) => map.set('.changes/next.md', f.makeInventory({ '.changes/next.md': queue }).get('.changes/next.md')));
  const second = await propose(f), main = f.context.sha;
  const ordinary = f.commits.get(second.head), anchor = f.commits.get(ordinary.parents[0].sha);
  assert.deepEqual(anchor.parents, [{ sha: main }, { sha: first.head }]);
  assert.equal(anchor.tree.sha, f.commits.get(main).tree.sha);
  assert.notEqual(ordinary.tree.sha, anchor.tree.sha);
  assert.equal((await propose(f)).action, 'no-op');
});

test('unset or conflicting disposition leaves the exact superseded ref untouched', async () => {
  for (const disposition of [null, 'retain-and-exclude']) {
    const { f, old } = await legacy(disposition);
    await assert.rejects(() => propose(f), { code: 'proposal-history-disposition' });
    assert.equal(f.tip, old);
    assert.deepEqual(writes(f), []);
  }
  const { f, old } = await legacy('retain', false);
  await assert.rejects(() => propose(f), { code: 'proposal-history-disposition' });
  assert.equal(f.tip, old);
  assert.deepEqual(writes(f), []);
});

test('exact replacement and published authority distinguish persistent exclusion from retention', async () => {
  for (const [disposition, squash, ok] of [
    ['retain', false, true], ['exclude', true, true], ['exclude', false, false],
  ]) {
    const { f, pr, old } = await legacy(disposition);
    const base = f.context.sha;
    const result = await propose(f);
    assert.equal(result.action, 'rebuilt');
    const connector = f.commits.get(result.head), ordinary = f.commits.get(connector.parents[0].sha);
    assert.deepEqual(ordinary.parents, [{ sha: base }]);
    assert.equal(connector.parents[1].sha, old);
    assert.equal(connector.tree.sha, ordinary.tree.sha);
    assert.equal(pr.number, 134);
    if (disposition === 'exclude') assert.equal(result.mergeMethod, 'squash-only');
    assert.equal((await propose(f)).action, 'no-op');
    approve(f, pr);
    f.merge(squash);
    if (ok) assert.equal((await collect(f)).headSha, result.head);
    else {
      await assert.rejects(() => collect(f), { code: 'proposal-history-disposition' });
      await assert.rejects(() => app.plan(f.api, f.context, f.options), { code: 'proposal-history-disposition' });
    }
  }
});

test('overnight legacy replacement keeps the verified heading through landing', async () => {
  const { f, pr, old } = await legacy('retain');
  f.advance((map) => map.set('scripts/process-only.cjs', f.makeInventory({
    'scripts/process-only.cjs': "'use strict';\n",
  }).get('scripts/process-only.cjs')));
  f.commits.get(f.context.sha).committer.date = '2026-11-02T01:00:00Z';
  const pinned = await app.plan(f.api, f.context, f.options);
  const payload = await app.prepareProposal(f.api, f.context, pinned, f.options);
  assert.match(payload.prepared.updates['CHANGELOG.md'], /^## 1\.9\.0 — 2026-11-01$/m);
  const substituted = { ...pinned, replacementSource: { head: old, date: '2026-11-02' } };
  await assert.rejects(() => app.prepareProposal(f.api, f.context, substituted, f.options), { code: 'proposal-plan' });
  await assert.rejects(() => app.writeProposal(f.api, f.context, payload, substituted, f.options), { code: 'proposal-plan' });
  assert.deepEqual(writes(f), []);
  const result = await app.writeProposal(f.api, f.context, payload, pinned, f.options);
  const join = f.commits.get(result.head), ordinary = f.commits.get(join.parents[0].sha);
  assert.deepEqual(ordinary.parents, [{ sha: f.context.sha }]);
  assert.equal(join.parents[1].sha, old);
  assert.equal(join.tree.sha, ordinary.tree.sha);
  assert.equal((await propose(f)).action, 'no-op');
  approve(f, pr);
  f.merge();
  assert.equal((await collect(f)).headSha, result.head);
});

test('ordinary publication qualifies a rebuilt proposal against its immutable landed base', async (t) => {
  for (const [name, expected] of [
    ['historical main ancestor', null],
    ['current main', null],
    ['proposal-side ancestor', 'proposal-landing'],
    ['divergent base', 'proposal-landing'],
    ['substituted landing first parent', 'proposal-head'],
    ['substituted landing second parent', 'proposal-landing'],
    ['different landing tree', 'authority-reviewed-tree'],
    ['incomplete base ancestry', 'recovery-ancestry'],
    ['changed PR base on final read', 'pr-moved'],
  ]) {
    await t.test(name, async () => {
      const { f, pr, old } = await legacy('retain');
      const historical = pr.base.sha;
      const first = await propose(f);
      const main = f.advance((files) => {
        const path = 'scripts/process-only.cjs';
        files.set(path, f.makeInventory({ [path]: "'use strict';\n" }).get(path));
      });
      const rebuilt = await propose(f);
      assert.equal(rebuilt.action, 'rebuilt');
      assert.equal(rebuilt.pr, pr.number);
      const connector = f.commits.get(rebuilt.head), ordinary = f.commits.get(connector.parents[0].sha);
      assert.deepEqual(ordinary.parents, [{ sha: main }]);
      assert.equal(connector.parents[1].sha, first.head);
      assert.equal(connector.tree.sha, ordinary.tree.sha);
      assert.equal(pr.base.sha, historical);
      approve(f, pr);
      const landing = f.commits.get(f.merge());
      const mainTree = f.commits.get(main).tree.sha;
      const divergent = f.addCommit(null, [historical], mainTree);
      pr.base = { ...pr.base, sha: historical };
      switch (name) {
        case 'current main': pr.base.sha = main; break;
        case 'proposal-side ancestor': pr.base.sha = old; break;
        case 'divergent base': pr.base.sha = divergent; break;
        case 'substituted landing first parent': landing.parents[0] = { sha: divergent }; break;
        case 'substituted landing second parent': landing.parents[1] = { sha: first.head }; break;
        case 'different landing tree': landing.tree = { sha: mainTree }; break;
        case 'incomplete base ancestry': {
          const api = f.api;
          f.api = async (method, route, body) => {
            const result = await api(method, route, body);
            return route.includes(`/compare/${historical}...${main}?`)
              ? { data: { ...result.data, commits: [] } }
              : result;
          };
          break;
        }
        case 'changed PR base on final read': {
          const api = f.api;
          let reads = 0;
          f.api = async (method, route, body) => {
            const result = await api(method, route, body);
            return route.endsWith(`/pulls/${pr.number}`) && ++reads === 2
              ? { data: { ...pr, base: { ...pr.base, sha: main } } }
              : result;
          };
          break;
        }
      }
      const previousWrites = writes(f).length;
      if (expected) await assert.rejects(() => collect(f), { code: expected });
      else assert.equal((await collect(f)).headSha, rebuilt.head);
      assert.equal(writes(f).length, previousWrites);
    });
  }
});

test('legacy date cannot be prepared from an unverified original tree or unavailable PR read', async () => {
  for (const missingRead of [false, true]) {
    const { f, old } = await legacy('retain');
    f.advance(() => {});
    f.commits.get(f.context.sha).committer.date = '2026-11-02T01:00:00Z';
    const pinned = await app.plan(f.api, f.context, f.options);
    const payload = await app.prepareProposal(f.api, f.context, pinned, f.options);
    assert.deepEqual(pinned.replacementSource, { head: old, date: '2026-11-01' });
    const api = f.api;
    f.api = async (method, route, body) => {
      if (method === 'GET' && missingRead && route.endsWith('/pulls/134'))
        throw Object.assign(new Error('synthetic unavailable proposal'), { status: 503 });
      const response = await api(method, route, body);
      if (method === 'GET' && !missingRead && route.endsWith('/git/commits/' + old))
        return { data: { ...response.data, tree: f.commits.get(f.context.sha).tree } };
      return response;
    };
    const expected = missingRead ? { status: 503 } : { code: 'proposal-head' };
    await assert.rejects(() => app.prepareProposal(f.api, f.context, pinned, f.options), expected);
    await assert.rejects(() => app.writeProposal(f.api, f.context, payload, pinned, f.options), expected);
    assert.deepEqual(writes(f), []);
    assert.equal(f.tip, old);
  }
});

test('preserving an exact history date still refuses changed same-version notes before writes', async () => {
  const { f, old } = await legacy('retain');
  f.advance((map) => {
    const path = '.changes/metadata-query.md', fragment = map.get(path).bytes.toString('utf8');
    const edited = fragment.replace('Existing complete-record', 'Previous complete-record');
    assert.notEqual(edited, fragment);
    map.set(path, f.makeInventory({ [path]: edited }).get(path));
  });
  f.commits.get(f.context.sha).committer.date = '2026-11-02T01:00:00Z';
  const pinned = await app.plan(f.api, f.context, f.options);
  assert.deepEqual(pinned.replacementSource, { head: old, date: '2026-11-01' });
  const payload = await app.prepareProposal(f.api, f.context, pinned, f.options);
  assert.match(payload.prepared.notes, /Previous complete-record/);
  await assert.rejects(() => app.writeProposal(f.api, f.context, payload, pinned, f.options),
    { code: 'proposal-merge-proof' });
  assert.deepEqual(writes(f), []);
  assert.equal(f.tip, old);
});

test('a later version uses its own date after the dated replacement is published', async () => {
  const { f } = await legacy('retain');
  f.advance(() => {});
  f.commits.get(f.context.sha).committer.date = '2026-11-02T01:00:00Z';
  const first = await propose(f);
  f.advance(() => {});
  f.commits.get(f.context.sha).committer.date = '2026-11-03T01:00:00Z';
  const rebuilt = await propose(f);
  assert.equal(f.commits.get(rebuilt.head).parents[1].sha, first.head);
  f.publish(f.merge());
  f.advance((map) => map.set('.changes/next.md', f.makeInventory({ '.changes/next.md': queue }).get('.changes/next.md')));
  f.commits.get(f.context.sha).committer.date = '2026-11-04T01:00:00Z';
  const pinned = await app.plan(f.api, f.context, f.options);
  assert.equal(pinned.replacementSource, undefined);
  const payload = await app.prepareProposal(f.api, f.context, pinned, f.options);
  assert.match(payload.prepared.updates['CHANGELOG.md'], /^## 1\.9\.1 — 2026-11-04$/m);
});

test('persistent exclusion survives a later tree-neutral rollover through actual landed ancestry', async () => {
  for (const squash of [false, true]) {
    const { f, pr, old } = await legacy('exclude');
    const first = await propose(f);
    approve(f, pr);
    const firstLanding = f.merge(true);
    assert.equal((await collect(f)).headSha, first.head);
    f.publish(firstLanding);
    f.advance((map) => map.set('.changes/next.md', f.makeInventory({ '.changes/next.md': queue }).get('.changes/next.md')));
    const next = await propose(f), nextPr = f.pulls.find((p) => p.state === 'open');
    assert.equal(next.mergeMethod, 'squash-only');
    assert.notEqual(next.head, old);
    approve(f, nextPr);
    f.merge(squash);
    if (squash) assert.equal((await collect(f)).headSha, next.head);
    else await assert.rejects(() => collect(f), { code: 'proposal-history-disposition' });
  }
});

test('persistent exclusion also binds recovery intent landings', async () => {
  for (const squash of [false, true]) {
    const { f } = await legacy('exclude');
    await propose(f);
    f.merge(true);
    f.advance((map) => map.set('.changes/queued.md', f.makeInventory({ '.changes/queued.md': queue }).get('.changes/queued.md')));
    const recovery = await propose(f);
    assert.equal(recovery.mergeMethod, 'squash-only');
    const inventory = f.trees.get(recovery.tree);
    assert(inventory.has('.release/recovery/1.9.0/001.json'));
    assert(inventory.has('.changes/queued.md'));
    const pr = f.pulls.find((p) => p.state === 'open');
    approve(f, pr);
    f.merge(squash);
    if (squash) assert.equal((await collect(f)).headSha, recovery.head);
    else await assert.rejects(() => collect(f), { code: 'proposal-history-disposition' });
  }
});

test('a later anchor holds when Git would reintroduce an unrelated path', async () => {
  const f = proposalApiFixture();
  const first = await propose(f);
  const commit = f.commits.get(first.head), files = new Map(f.trees.get(commit.tree.sha));
  // A legacy published head and its squash had the same tree. The path was
  // removed on main since then, but it is still a new addition on the old side
  // relative to the common base. Git would silently add it to a blind anchor.
  const path = 'docs/extra.md';
  for (const [name, row] of f.makeInventory({ [path]: 'Unrelated to rollover.\n' })) files.set(name, row);
  const retained = f.addCommit(files, commit.parents.map((parent) => parent.sha));
  f.pulls.find((p) => p.state === 'open').head.sha = retained;
  f.tip = retained;
  f.publish(f.merge(true));
  f.advance((map) => {
    map.delete(path);
    map.set('.changes/next.md', f.makeInventory({ '.changes/next.md': queue }).get('.changes/next.md'));
  });
  const before = writes(f).length;
  await assert.rejects(() => propose(f), { code: 'proposal-merge-proof' });
  assert.equal(writes(f).length, before);
});

test('the old metadata-bearing merge cannot confer authority even with approval and retention', async () => {
  const { f, pr } = await legacy('retain');
  approve(f, pr);
  f.merge();
  await assert.rejects(() => collect(f), { code: 'proposal-landing' });
});

test('a provider failure cannot prove that excluded history is absent', async () => {
  const { f, old } = await legacy('exclude');
  const original = f.api;
  f.api = (method, route, body) => {
    if (route.includes('/compare/' + old)) throw Object.assign(new Error('synthetic unavailable comparison'), { status: 503 });
    return original(method, route, body);
  };
  await assert.rejects(() => propose(f), { status: 503 });
  assert.equal(f.tip, old);
  assert.deepEqual(writes(f), []);
});

test('landing cannot claim squash with normal parents, even if the tree matches', () => {
  const head = { sha: '2'.repeat(40), tree: { sha: '7'.repeat(40) } };
  const base = '1'.repeat(40);
  const landing = { sha: '3'.repeat(40), tree: head.tree, parents: [{ sha: base }, { sha: head.sha }] };
  assert.throws(() => policy.requireLanding({ landing, head, layout: { base }, method: 'squash-only' }),
    { code: 'proposal-landing' });
  assert.doesNotThrow(() => policy.requireLanding({
    landing: { ...landing, parents: [{ sha: base }] }, head, layout: { base }, method: 'squash-only',
  }));
});

const rcPlan = (f) => app.plan(f.api, f.context, f.options);
const rcAuthority = (f, pinned) => app.collectRcAuthority(f.api, f.context, pinned, 'authority', f.options);

test('clean RC main can qualify even if the held node is on the retained ref', async () => {
  const f = rcFixture();
  f.tip = f.addCommit(f.files, [f.context.sha]);
  f.options.historyRule = { repository: f.repository, head: f.tip, disposition: null };
  const pinned = await rcPlan(f);
  assert.equal((await rcAuthority(f, pinned)).identity.version, '2.0.0-rc.0');
  assert(f.calls.some((c) => c.route.includes('/compare/' + f.tip + '...' + f.context.sha)));
  assert(f.calls.every((c) => c.method === 'GET'));
});

test('RC refuses excluded or undecided actual main and independently keeps ordinary checks for retention', async () => {
  for (const disposition of ['exclude', null, 'retain']) {
    const f = rcFixture(), pinned = await rcPlan(f);
    f.options.historyRule = { repository: f.repository, head: f.originalHead, disposition };
    if (disposition === 'retain') {
      assert.equal((await rcAuthority(f, await rcPlan(f))).identity.sourceSha, f.context.sha);
      f.app.metadata.client_id = 'different-fixture-app';
      await assert.rejects(() => rcAuthority(f, pinned), { code: 'rc-app' });
    } else {
      await assert.rejects(() => rcPlan(f), { code: 'proposal-history-disposition' });
      await assert.rejects(() => rcAuthority(f, pinned), { code: 'proposal-history-disposition' });
      assert(!f.calls.some((c) => c.route.startsWith('/apps/')));
    }
    assert(f.calls.every((c) => c.method === 'GET'));
  }
});

test('RC rechecks required main comparison after granting identity, before release and publish effects', async () => {
  const f = rcFixture();
  // Use the real protected rule with simulated, read-only comparison replies.
  f.repository.id = 1412256080;
  const old = policy.ruleFor(f.repository).head;
  const original = f.api, comparison = '/compare/' + old + '...' + f.context.sha;
  let complete = true, comparisons = 0;
  f.api = (method, route, body) => {
    assert.equal(method, 'GET', 'No external effect');
    if (!route.includes(comparison)) return original(method, route, body);
    comparisons++;
    return { data: { status: 'behind', ahead_by: 0, behind_by: 1, total_commits: 0,
      base_commit: { sha: old }, merge_base_commit: { sha: f.context.sha }, commits: complete ? [] : null } };
  };
  const pinned = await rcPlan(f), { identity } = await rcAuthority(f, pinned);
  assert.equal(comparisons, 2);
  complete = false;
  for (const stage of ['release', 'publish']) {
    f.setRole(stage);
    await assert.rejects(() => app.runStage(stage, {
      api: f.api,
      context: f.context,
      fetcher: f.fetcher,
      env: { PLAN_JSON: JSON.stringify(pinned), IDENTITY_JSON: JSON.stringify(identity),
        APP_SLUG: 'release-app', APP_CLIENT_ID: 'public-client-id' },
      io: { write: () => assert.fail('No local publish payload'), publishFile: () => assert.fail('No publication staging') },
    }), { code: 'recovery-ancestry' });
  }
  assert.equal(comparisons, 4);
  assert(!f.calls.some((c) => c.route.includes('/actions/artifacts/')));
  assert(f.calls.every((c) => c.method === 'GET'));
});
