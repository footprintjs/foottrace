import type { LogAddress } from '../../memory/eventPosition.js';

/** Minimal synchronous SQLite surface, including node:sqlite DatabaseSync. The host owns its lifetime. */
export interface SqliteCommitDatabase {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...values: (string | number)[]): { readonly changes: number | bigint };
    get(...values: (string | number)[]): unknown;
  };
}

/** Preserve this exact receipt in the authorized recording, independently of the index. */
export interface CommitIndexRef {
  readonly address: LogAddress;
  readonly revision: string;
  readonly commits: number;
  readonly digest: string;
}

export interface Coordinate {
  readonly kind: 'header' | 'field' | 'stage' | 'writer';
  readonly key: string;
  readonly position: number;
}
export interface Page extends Coordinate {
  readonly body: string;
}
export interface SavedPage extends Page {
  readonly nonce: string;
  readonly proof: string;
}

export const TREE_HEIGHT = 16;
export const PAGE_LIMIT = 2 ** TREE_HEIGHT;
export const PAGE_BYTES = 1024 * 1024;
export const TOTAL_BYTES = 32 * PAGE_BYTES;
