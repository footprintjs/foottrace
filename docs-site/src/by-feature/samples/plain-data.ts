import { night, paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import {
  isCommitBundle, parseRuntimeStageId,
} from 'foottrace';
import {
  canonicalizeJson,
} from 'foottrace/canonical-json';

// `night` is a saved run. It becomes text,
// and comes back.
const text = JSON.stringify(night.commitLog);
const rows: unknown[] = JSON.parse(text);

for (const row of rows.filter(isCommitBundle)) {
  const id = parseRuntimeStageId(row.runtimeStageId);
  console.log(id.stageId, '→', Object.keys(row.overwrite));
}

// The same data gives the same text.
const one = canonicalizeJson({ sled: 'North', parcel: 4 });
const two = canonicalizeJson({ parcel: 4, sled: 'North' });
console.log(one, one === two);
// #endregion
export const answer = { title: 'What it prints', lines };
