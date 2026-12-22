---
type: documentation
bump: patch
---

- Two facts that the notes of 4.4.0 leave out. A reader older than 4.4.0 does not always show a merged `Date` or `Map` as `{}`: when an object was there before, it shows that old object. And 4.4.0 also fixed `deepEqual` for a class of which one instance cannot be copied, because it holds a function. After such an instance was compared, plain instances of that class counted as unreadable: equal content gave `false`, and different content gave `true` with `'copies'`.
