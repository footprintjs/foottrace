'use strict';
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { validSha } = require('./release-control.cjs');

const fail = () => Object.assign(new Error('proposal-merge-proof'), { code: 'proposal-merge-proof' });
const repository = 'https://github.com/footprintjs/foottrace.git';

// No checkout, user/repository Git config, hooks, credential helper, or App
// credentials. Fetch only immutable objects from the fixed public repository.
function gitProof({ left, right, inventory }, source = repository) {
  if (![left, right].every(validSha)) throw fail();
  const directory = mkdtempSync(join(tmpdir(), 'foottrace-merge-'));
  const environment = {
    PATH: process.env.PATH,
    HOME: directory,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'Foottrace merge proof',
    GIT_AUTHOR_EMAIL: 'proof@invalid.example',
    GIT_COMMITTER_NAME: 'Foottrace merge proof',
    GIT_COMMITTER_EMAIL: 'proof@invalid.example',
  };
  const git = (args, input) => execFileSync('git', [
    '-c', 'credential.helper=', '-c', 'http.followRedirects=false', '-c', 'core.attributesFile=/dev/null', ...args,
  ], { cwd: directory, env: environment, input, encoding: 'utf8', stdio: 'pipe', timeout: 30_000, maxBuffer: 1024 * 1024 }).trim();
  try {
    git(['init', '--bare', '--template=', '--object-format=sha1']);
    git(['fetch', '--no-tags', '--no-recurse-submodules', source, left, right]);
    if (git(['rev-parse', '--is-shallow-repository']) !== 'false') throw fail();
    let first = left;
    if (inventory) {
      const entries = [];
      for (const [path, row] of inventory) {
        const blob = row.bytes === undefined ? row.sha : git(['hash-object', '-w', '--stdin'], row.bytes);
        if (blob !== row.sha) throw fail();
        entries.push(row.mode + ' ' + blob + '\t' + path + '\0');
      }
      git(['update-index', '-z', '--index-info'], entries.join(''));
      first = git(['commit-tree', git(['write-tree']), '-p', left], 'Release tree proof\n');
    }
    const bases = git(['merge-base', '--all', first, right]);
    if (!validSha(bases)) throw fail();
    const tree = git(['merge-tree', '--write-tree', first, right]);
    if (!validSha(tree)) throw fail();
    return tree;
  } catch {
    throw fail();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

module.exports = { gitProof };
