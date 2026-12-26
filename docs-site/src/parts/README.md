# parts

What every page of this site is made of. foottrace goes back in time, so the site is the clock tower of an old city, by night: each button, box, list, line and value is a part of it. What asks "why did this happen?" has the same parts in another world, a detective film in black and white ([`../detective`](../detective/README.md)).

## One rule for what a thing looks like

- **Blue enamel that brass holds** is what a hand can press or turn.
- **Paper** is what you read.
- **Lit figures on a black board** are what was true: values, answers, and what is typed into a terminal.
- **A mark** is one thing in a list, or a step. The hand points at the one where you are.

## The parts

| Part | What it is for |
|---|---|
| `.crown` | A button, or a link that looks like one. `.quiet` when it is not the first thing to press, `.small` inside of a text. |
| `.push` | A small round button that stops what moves. It stays in while all stands still. |
| `.key` | One of several to choose from. The chosen one is brass and stays in. |
| `.case` | A box: a frame of stone with a line of gold. `.fine` when it holds words and no picture. |
| `.paper` | What lies in a frame and is read. Its ink is blue, by night too. |
| `.lit` | A value or an answer from a record. |
| `.plate` | Code. |
| `.scale` | A list, when each thing in it leads somewhere or has a name. |
| `.track` | A line between two things. |
| `.opens` | What opens and closes: the `summary` of a `details`. |
| `<BigDial at={9} />` | Between two large sections. `at` is the number below the hand. |
| `<Pendulum around="…">` | Who made it. Once on a page, at its end. |

Much of a page is written by the framework: code in a guide, the menu, "On this page", the step to the next page. It cannot have these classes, so `parts.css` names its selectors beside them. A look is written only once.

## The files

| File | One job |
|---|---|
| `parts.css` | The parts, and the enamel, metal, stone and paper they are made of. |
| `frame.css` | What is around every page: the search, the menu, "On this page", the ring around what the keyboard is at. |
| `reading.css` | The running text of the guides and of the reference. |
| `BigDial.astro`, `Pendulum.astro`, `HeaderLogo.astro` | The two ornaments, and the logo in the header. |
| `*.svg` | Drawn by [`pictures/rim.mjs`](../../pictures/rim.mjs). Change that, and run `node pictures/rim.mjs`. |

The colours are in [`../styles/custom.css`](../styles/custom.css): the blue of the night, and pale stone by day.

## The rules

- **A button and a box are plain.** They have no pattern, because it would take the eye away from the words. Only the tower in the pictures has blocks of stone, and they are quiet too. What shines is brass, and there is little of it.
- **The dial is black and white, and the stone is cold and grey.** So the clock is the first thing that one sees. Gold is for its wheels and for what a hand can press.
- **A page asks for a part, and never draws its own.** If something is missing, it becomes a part here.
- **A colour has a name.** A page that needs one takes `--gold`, `--soft`, `--hair` or another name, so that it is right by night and by day.
- **A page that is always dark says so in its head**, with `color-scheme: dark` ([`../about.ts`](../about.ts)). Its header and footer then are dark too, and nothing flashes. The build stops when one forgets it.
- **What moves is an ornament, and it comes to rest.** The dials turn while a reader scrolls, and a pendulum swings a few times. Where the browser cannot do that, or the reader wants less motion, they stand still, and nothing is missing.
- **Every word can be read.** [`checks/parts.test.mjs`](../../checks/parts.test.mjs) measures the letters against what is behind them.
