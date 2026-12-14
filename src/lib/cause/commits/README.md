# Backward commit evidence

Use the [public cause guide](../../../../docs/cause.md#read-individual-commits-and-fields) for the contract.

1. `graph.ts` creates query-local budgets and header reuse. `fallback.ts` selects this reader only for the explicitly enabled, incomplete, oversized snapshot case.
2. `types.ts` defines immutable storage coordinates. `snapshot.ts` adapts an existing in-memory log by indexing just the headers once per walk.
3. `loader.ts` gates each read, checks response coordinates and bounds waiting. `header.ts` validates native window stamps, trace paths, verbs and redactions without reading operands.
4. `pages.ts` resolves the requested execution, field prefix and writer references. `parents.ts` emits immediate edges into the ordinary bounded cause walker.

The edge set is always partial. Keep uncertainty explicit. In particular, never substitute another commit for a hidden or ambiguous writer.
