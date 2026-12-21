---
type: added
bump: minor
---

- The walk back says when a step read a key and got no value. `causalChain`, `sliceForKey` and `sliceToJSON` carry `absentReads` with the key names, and the text reads `read and found nothing: taxRate (written at runs › tax › taxRate by tax#2)`. A longer path is named when it held a value under the same name, because a fork branch writes under its own namespace. The names come from the execution tree, which keeps the last read of each key, so use `keysReadFromExecutionTree`; any other reads source says nothing. A key the step wrote itself is left out when it may have had the value first. `preRunReads` is unchanged.
