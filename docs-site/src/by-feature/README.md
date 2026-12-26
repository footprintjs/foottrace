# by-feature

The docs, one page for each feature: its picture, its code, what the code prints, its API with the options of each call, and the guides that tell more. The menu, the home page and the Features page have the same names and words, because all of them read one list.

| File | One job |
|---|---|
| `list.ts` | The features in the order of the menu. For each one: its picture, if it asks why, its API, the options to show first, and its guides. |
| `menu.ts` | The features as items of the menu. Those that ask why have a green mark. |
| `guides.ts` | On the page of a guide, marks its feature in the menu. |
| `samples/` | A small whole program for each feature. It runs while the site is built, and the page shows its code and what it printed. |
| `printed.ts` | For the samples: the saved night, and a `console` that keeps what it is given. |
| `Feature.astro`, `Tracks.astro`, `feature.css` | The page. It is dark in both themes, as the Features page is. Without a picture, a few footprints go across its top. |

The cards themselves come from the package [`footprint-docs`](https://github.com/footprintjs/footprint-docs), which reads the comments and the types of the library. [`../reference.ts`](../reference.ts) tells it about this library.

## A new feature

1. Give it a place in `list.ts`. `look` is the name of its picture, if it has one. With `why: true` its page, its tile and its mark are those of [the detective](../detective/README.md), and its picture has to be one of theirs (`NOIR` in [`shots.ts`](../../pictures/shots.ts)).
2. Write `samples/<slug>.ts`: the code between `// #region code` and `// #endregion`, and an `answer`.
3. Run `npm run docs` in the root, then `npm test` here in `docs-site`.

## The rules

- **Few options first.** `first` names those that most people need, and all that nobody can leave out. The others stand behind "more options".
- **The words are in the code.** A card shows the sentences that the comment begins with, up to 170 letters. When a card is hard to read, change the comment.
- **Nothing is forgotten.** Each function that the package gives, and each thing that a frame, a log and a cursor can do, is on a page, or on a list with the reason in [`checks/by-feature.test.mjs`](../../checks/by-feature.test.mjs). So a new name of the library fails that test until it has a place.
- **A wrong name stops the build.** So does an option that the library no longer has, and a feature without a sample.
- **What a page shows has run.** No answer is written by hand.

`/foottrace/api/` has every name from A to Z, for the search and for an AI.
