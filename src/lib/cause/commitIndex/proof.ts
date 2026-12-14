import { valueDigest } from '../../values/digest.js';
import { valueId } from '../../values/limits.js';
import { addressKey, RecordRefusal } from '../recordValidation.js';
import { TREE_HEIGHT, type CommitIndexRef, type Page, type SavedPage } from './types.js';

type Revision = Omit<CommitIndexRef, 'digest'>;
export const namespace = (ref: Revision) => JSON.stringify([addressKey(ref.address), ref.revision]);
const hash = (fields: unknown[]) => valueDigest(JSON.stringify(fields), 1000);
const leaf = (p: Page) => hash(['page', p.kind, p.key, p.position, p.body]);
const pair = (left: string, right: string) => hash(['pair', left, right]);
const root = (ref: Revision, nonce: string, tree: string) =>
  hash(['foottrace.commit-index.v1', namespace(ref), ref.commits, nonce, tree]);

/** Do not enqueue one cryptographic operation per row at once. */
async function layer(count: number, digest: (index: number) => Promise<string>): Promise<string[]> {
  const output = new Array<string>(count);
  let index = 0;
  const next = async () => {
    while (index < count) {
      const position = index++;
      output[position] = await digest(position);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, count) }, next));
  return output;
}

/** Every page has its own membership proof. Reads never fetch other pages to verify it. */
export async function seal(ref: Revision, pages: readonly Page[]) {
  const nonce = globalThis.crypto.randomUUID();
  const tree = [await layer(pages.length, (i) => leaf(pages[i]))];
  while (tree.at(-1)!.length > 1) {
    const row = tree.at(-1)!;
    tree.push(await layer(Math.ceil(row.length / 2), (i) => pair(row[i * 2], row[i * 2 + 1] ?? row[i * 2])));
  }
  return {
    nonce,
    digest: await root(ref, nonce, tree.at(-1)![0]),
    proof(position: number) {
      const siblings: string[] = [];
      for (let i = 0; i < tree.length - 1; i++, position >>>= 1) {
        const row = tree[i];
        siblings.push((position % 2 ? 'L' : 'R') + (row[position ^ 1] ?? row[position]));
      }
      return JSON.stringify(siblings);
    },
  };
}

export async function verify(ref: CommitIndexRef, page: SavedPage, check: () => void) {
  const siblings: unknown = JSON.parse(page.proof);
  if (!Array.isArray(siblings) || siblings.length > TREE_HEIGHT) throw new RecordRefusal();
  let current = await leaf(page);
  for (const step of siblings) {
    check();
    if (typeof step !== 'string' || !['L', 'R'].includes(step[0]) || !valueId(step.slice(1))) throw new RecordRefusal();
    current = step[0] === 'L' ? await pair(step.slice(1), current) : await pair(current, step.slice(1));
  }
  check();
  if ((await root(ref, page.nonce, current)) !== ref.digest) throw new RecordRefusal('stale');
}
