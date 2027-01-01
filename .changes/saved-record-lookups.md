---
type: changed
bump: major
---

- Migration: When inspecting JSON, pass `{ source: 'saved', initialState }` to `findLastWriter`, `findLastWriterWithBasis` and `findReadSources`. Omit `initialState` if it was not recorded. Live calls keep their existing path behavior. A malformed trace path now creates a gap instead of throwing during writer lookup.
- Record mixed list and object writes using the correct container for later fields, including `length`. Earlier files that lost a required value during serialization still contain a gap.
