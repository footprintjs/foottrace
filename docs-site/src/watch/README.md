# watch

What every page of this site is made of. foottrace goes back in time, so the site is a watch: each button, box, list, line and value is a part of one.

## One rule for what a thing looks like

- **Brass** is what a hand can press or turn.
- **Enamel** is what you read: blue at night, white by day.
- **Lit figures on a black board** are what was true: values, answers, and what is typed into a terminal.
- **A mark** is one thing in a list, or a step. The hand points at the one where you are.

## The parts

| Part | What it is for |
|---|---|
| `.crown` | A button, or a link that looks like one. `.quiet` when it is not the first thing to press, `.small` inside of a text. |
| `.push` | A small round button that stops what moves. It stays in while all stands still. |
| `.key` | One of several to choose from. The chosen one is brass and stays in. |
| `.case` | A box. `.fine` when it holds words and no picture. |
| `.lit` | A value or an answer from a record. |
| `.plate` | Code. |
| `.scale` | A list, when each thing in it leads somewhere or has a name. |
| `.track` | A line between two things. |
| `.opens` | What opens and closes: the `summary` of a `details`. |
| `<BigDial at={9} />` | Between two large sections. `at` is the number below the hand. |
| `<Back around="…">` | Who made it. Once on a page, at its end. |

Much of a page is written by the framework: code in a guide, the menu, "On this page", the step to the next page. It cannot have these classes, so `parts.css` names its selectors beside them. A look is written only once.

## The files

| File | One job |
|---|---|
| `parts.css` | The parts, and the metal they are made of. |
| `frame.css` | What is around every page: the search, the menu, "On this page", the ring around what the keyboard is at. |
| `reading.css` | The running text of the guides and of the reference. |
| `BigDial.astro`, `Back.astro`, `HeaderWatch.astro` | The three ornaments. |
| `*.svg` | Drawn by [`pictures/rim.mjs`](../../pictures/rim.mjs). Change that, and run `node pictures/rim.mjs`. |

The colours are in [`../styles/custom.css`](../styles/custom.css): one night and one day.

## The rules

- **A page asks for a part, and never draws its own.** If something is missing, it becomes a part here.
- **A colour has a name.** A page that needs one takes `--gold`, `--soft`, `--hair` or another name, so that it is right by night and by day.
- **A page that is always dark says so in its head**, with `color-scheme: dark` ([`../about.ts`](../about.ts)). Its header and footer then are dark too, and nothing flashes. The build stops when one forgets it.
- **What moves is an ornament, and it comes to rest.** The dials turn while a reader scrolls. Where the browser cannot do that, or the reader wants less motion, they stand still, and nothing is missing.
- **Every word can be read.** [`checks/watch.test.mjs`](../../checks/watch.test.mjs) measures the letters against what is behind them.
