# Indexed commit storage

The [cause guide](../../../../docs/cause.md#persist-commit-evidence-in-sqlite) defines the public contract. These modules adapt [backward commit evidence](../commits/README.md) to a synchronous, host-owned SQLite connection.

- `produce.ts` snapshots admitted metadata from the native reader. Every writer interval ends at the next write, even when the next write must be withheld.
- `proof.ts` authenticates each page against one independent receipt. A fresh nonce distinguishes replacement indexes.
- `sql.ts` owns the two tables, exact lookups and atomic insertion and removal. Only the host opens or closes a database.
- `admit.ts` validates immutable coordinates. `open.ts` checks grants and verifies each selected row before projecting it. `write.ts` exposes the producer and retention operations.

The public adapter refuses ambiguous writer requests. The graph may independently verify that the addressed commit contains an overlapping write. Only this verified overlap can become a per-key gap while retaining other checked edges. A stale or unauthorized read still refuses the entire adjacency.
