'use strict';
const { validSha } = require('./release-control.cjs');

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

// Complete, bounded comparison distinguishes a proved non-ancestor from an
// unavailable or incomplete response. The latter is never evidence of absence.
async function compareAncestry(readPage, from, to) {
  if (![from, to].every(validSha)) fail('recovery-ancestry');
  const seen = new Set();
  let previous;
  for (let page = 1; page <= 10; page++) {
    const value = await readPage(from, to, page);
    const { status, ahead_by: ahead, behind_by: behind, total_commits: total, commits } = value;
    const common = value.merge_base_commit?.sha;
    const tuple = JSON.stringify([status, ahead, behind, total, common]);
    const identical = from === to && status === 'identical' && common === from && ahead === 0 && behind === 0;
    const reachable = from !== to && status === 'ahead' && common === from && ahead > 0 && behind === 0;
    const older = from !== to && status === 'behind' && common === to && ahead === 0 && behind > 0;
    const divergent = from !== to && status === 'diverged' && common !== from && common !== to && ahead > 0 && behind > 0;
    if (value.base_commit?.sha !== from || !validSha(common) ||
      ![ahead, behind].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1000) ||
      total !== ahead || !Array.isArray(commits) || commits.length > 100 ||
      (previous !== undefined && previous !== tuple) || !(identical || reachable || older || divergent))
      fail('recovery-ancestry');
    previous = tuple;
    for (const c of commits) {
      if (!validSha(c.sha) || c.sha === from || seen.has(c.sha)) fail('recovery-ancestry');
      seen.add(c.sha);
    }
    if (seen.size > total) fail('recovery-ancestry');
    if (seen.size === total) {
      if (total && commits.at(-1)?.sha !== to) fail('recovery-ancestry');
      return identical || reachable;
    }
    if (commits.length !== 100) fail('recovery-ancestry');
  }
  fail('recovery-ancestry');
}

module.exports = { compareAncestry };
