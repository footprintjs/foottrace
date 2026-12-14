import { RecordRefusal, recordOwn } from '../recordValidation.js';
import { namespace } from './proof.js';
import {
  PAGE_BYTES,
  type CommitIndexRef,
  type Coordinate,
  type Page,
  type SavedPage,
  type SqliteCommitDatabase,
} from './types.js';

const revisions = 'foottrace_commit_revisions_v1',
  pages = 'foottrace_commit_pages_v1';
const schema = `
  CREATE TABLE IF NOT EXISTS ${revisions} (
    scope TEXT NOT NULL PRIMARY KEY, digest TEXT NOT NULL, nonce TEXT NOT NULL, commits INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS ${pages} (
    scope TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, pos INTEGER NOT NULL,
    body TEXT NOT NULL, proof TEXT NOT NULL,
    PRIMARY KEY(scope,kind,name,pos)
  ) WITHOUT ROWID;`;

/** A savepoint works inside an existing recording transaction as well as on its own. */
function atomic<T>(db: SqliteCommitDatabase, work: () => T): T {
  db.exec('SAVEPOINT ft_commit_index');
  try {
    const result = work();
    db.exec('RELEASE ft_commit_index');
    return result;
  } catch (error) {
    db.exec('ROLLBACK TO ft_commit_index; RELEASE ft_commit_index');
    throw error;
  }
}

export function insert(
  db: SqliteCommitDatabase,
  ref: CommitIndexRef,
  entries: readonly Page[],
  sealed: { nonce: string; proof(position: number): string },
) {
  atomic(db, () => {
    db.exec(schema);
    const scope = namespace(ref);
    const added = db
      .prepare(`INSERT OR IGNORE INTO ${revisions} VALUES (?,?,?,?)`)
      .run(scope, ref.digest, sealed.nonce, ref.commits);
    if (Number(added.changes) !== 1) throw new RecordRefusal('ambiguous');
    const put = db.prepare(`INSERT INTO ${pages} VALUES (?,?,?,?,?,?)`);
    entries.forEach((entry, i) => {
      const added = put.run(scope, entry.kind, JSON.stringify(entry.key), entry.position, entry.body, sealed.proof(i));
      if (Number(added.changes) !== 1) throw new RecordRefusal();
    });
  });
}

export function remove(db: SqliteCommitDatabase, ref: CommitIndexRef) {
  return atomic(db, () => {
    const scope = namespace(ref);
    const gone = db
      .prepare(`DELETE FROM ${revisions} WHERE scope=? AND digest=? AND commits=?`)
      .run(scope, ref.digest, ref.commits);
    if (Number(gone.changes) !== 1) return false;
    db.prepare(`DELETE FROM ${pages} WHERE scope=?`).run(scope);
    return true;
  });
}

/** Select the nearest row first. Never filter a damaged writer out and select its predecessor. */
export function lookup(db: SqliteCommitDatabase, ref: CommitIndexRef, request: Coordinate): SavedPage {
  const op = request.kind === 'writer' ? '<' : '=';
  const row = db
    .prepare(
      `SELECT p.pos,
       CASE WHEN p.pos<0 OR p.kind='header' THEN 1 ELSE EXISTS (
         SELECT 1 FROM ${pages} h
         WHERE h.scope=p.scope AND h.kind='header' AND h.name='""' AND h.pos=p.pos
       ) END AS present,
       CASE WHEN length(CAST(r.nonce AS BLOB)) <= 64 THEN r.nonce END AS nonce,
       CASE WHEN length(CAST(p.body AS BLOB)) <= ${PAGE_BYTES} THEN p.body END AS body,
       CASE WHEN length(CAST(p.proof AS BLOB)) <= 2048 THEN p.proof END AS proof
    FROM ${revisions} r JOIN ${pages} p ON r.scope=p.scope
    WHERE r.scope=? AND r.digest=? AND r.commits=? AND p.kind=? AND p.name=? AND p.pos ${op} ?
    ORDER BY p.pos DESC LIMIT 1`,
    )
    .get(namespace(ref), ref.digest, ref.commits, request.kind, JSON.stringify(request.key), request.position);
  if (row === undefined || recordOwn(row, 'present') !== 1) throw new RecordRefusal('unavailable');
  const position = recordOwn(row, 'pos'),
    nonce = recordOwn(row, 'nonce'),
    body = recordOwn(row, 'body'),
    proof = recordOwn(row, 'proof');
  if (
    typeof position !== 'number' ||
    !Number.isSafeInteger(position) ||
    (request.kind === 'writer' ? position < -1 || position >= request.position : position !== request.position) ||
    typeof nonce !== 'string' ||
    nonce.length > 64 ||
    typeof body !== 'string' ||
    body.length > PAGE_BYTES ||
    typeof proof !== 'string' ||
    proof.length > 2048
  )
    throw new RecordRefusal();
  return { ...request, position, nonce, body, proof };
}
