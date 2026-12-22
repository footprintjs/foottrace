---
type: fixed
bump: patch
---

- An object from another realm counts as a plain object. Under Jest, and in any `vm` context, `structuredClone` belongs to the outer realm, so committed objects were taken for values this library cannot read. A `Map` or a `Set` written again with equal objects inside it then left an extra row in the commit log, and a development check could report a change that did not happen.
