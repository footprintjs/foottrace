import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { gitProof } = require('../../scripts/release-merge-proof.cjs');

export function fixtureMergeProof(input, { commits, trees, commitBytes }) {
  const dir = mkdtempSync(join(tmpdir(), 'foottrace-fixture-'));
  const env = { ...process.env, HOME: dir, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (args, stdin) => execFileSync('git', args, {
    cwd: dir, input: stdin, encoding: 'utf8', env, stdio: 'pipe', timeout: 5000,
  }).trim();
  try {
    git(['init', '--bare', '--template=', '--object-format=sha1']);
    const seen = new Set();
    function importCommit(id) {
      if (seen.has(id)) return;
      seen.add(id);
      const commit = commits.get(id);
      assert(commit, id);
      for (const { sha } of commit.parents) importCommit(sha);
      git(['read-tree', '--empty']);
      const rows = [];
      for (const [path, row] of trees.get(commit.tree.sha)) {
        assert.equal(git(['hash-object', '-w', '--stdin'], row.bytes), row.sha);
        rows.push(`${row.mode} ${row.sha}\t${path}\0`);
      }
      git(['update-index', '-z', '--index-info'], rows.join(''));
      assert.equal(git(['write-tree']), commit.tree.sha);
      assert.equal(git(['hash-object', '-t', 'commit', '-w', '--stdin'], commitBytes.get(id)), id);
    }
    importCommit(input.left);
    importCommit(input.right);
    return gitProof(input, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
