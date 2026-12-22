---
type: added
bump: minor
---

- `RecordFrame.keep(key, inside?)` (`foottrace/write`): what the step has at a state key, asked right BEFORE a write that takes it away. It copies nothing. After the write, `peek()` looks at the value and `own()` gives the step's own copy with every edit it made there, to edit further or to write under another key. This is what `const items = own('items'); …; delete 'items'; write 'done' ← items` needs so that no edit is lost. A kept value counts as a read, at the moment it was kept, once it is asked for; a write alone reads nothing. The type is `KeptValue`.
