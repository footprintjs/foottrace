import { paper } from '../printed.ts';
const { lines, console } = paper();
// #region code
import {
  createValueTable, readValueRecord,
  type ValueReference,
} from 'foottrace/values';

const rules = 'Each parcel goes to its town. '.repeat(40);
const table = createValueTable({ redact: (value) => value });

// Three steps had the same long text.
const steps: ValueReference[] = [];
for (const step of ['find', 'choose', 'load']) {
  const put = await table.intern('rules', rules);
  if (put.status !== 'stored') continue;
  steps.push(put.reference);
  console.log(step, 'reused:', put.reused);
}
const text = JSON.stringify(table.record({ steps }));
console.log(text.length, 'instead of', 3 * rules.length);

const { values } = await readValueRecord(JSON.parse(text));
const last = values!.resolve(steps[2]!);
console.log('the same text:', last === rules);
// #endregion
export const answer = { title: 'What it prints', lines };
