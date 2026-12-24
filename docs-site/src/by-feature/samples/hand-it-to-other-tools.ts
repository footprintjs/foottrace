import { night, paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import { exportProv } from 'foottrace/prov';

// `night` is a saved run, from a file.
const { commitLog } = night;
const { document, complete, gaps } = await exportProv(
  { commitLog },
  { base: 'https://example.com/night/' },
);
const graph = document['@graph'];
console.log(graph.length, 'things. One of them:');
console.log(graph.find((one) => one['ft:path'] === 'sled'));
console.log('complete:', complete);
for (const { reason } of gaps) console.log('-', reason);
// #endregion
export const answer = { title: 'What it prints', lines };
