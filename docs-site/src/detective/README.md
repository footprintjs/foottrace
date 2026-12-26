# detective

foottrace does two things, and each of them has its own look. **What was it like then?** is the lit clock of the tower ([`../parts`](../parts/README.md)). **Why did this happen?** is this folder: a detective film in black and white, in the street below the same tower.

## One rule for the colour

Everything is grey, and only what the question found is **green**. So green always means the same: this step led to the answer. By the clock, the light in a print is amber.

## Where it is

- On the home page: the street with the lens (`Detective.astro`), and below it both looks side by side (`Sides.astro`).
- On a tile, a panel or an answer that asks why: the class `noir`. It has the edge of a film, and the frame around it stays.
- On the page of a feature with `why: true` ([`../by-feature/list.ts`](../by-feature/list.ts)): all of it. The head of the page says so with `noir` from [`../about.ts`](../about.ts), and its mark in the menu is green.

A page uses the same parts as everywhere: `.crown`, `.case`, `.lit`, `.plate`. Here they get other colours and hard edges, and that is all in `noir.css`. No page draws its own.

## The files

| File | One job |
|---|---|
| `noir.css` | The look: colours, edges, the edge of a film, and the colours of code. |
| `case.ts` | The case: its question, and a clue for each step that foottrace names on the way back. |
| `Detective.astro`, `detective.css` | The street and the case file. |
| `lens.ts` | Lets a reader pull the lens. It writes what it finds into the file. |
| `plan.ts` | Where the prints, the lamp and the figure stand, and where each print is in a picture. |
| `Sides.astro`, `sides.css` | The detective beside the clock. |
| `Foot.astro` | One print, for a list. |
| `pictures/` | Drawn by [`pictures/detective.ts`](../../pictures/detective.ts). Change that or `plan.ts`, and run `node pictures/detective.mjs`. |

## The rules

- **A clue comes from the record.** The way back is computed while the site is built. The print that is no clue is there too, and says why.
- **The two looks meet, and do not mix.** "Go to step 9" leads from a clue to that step on the clock.
- **Nothing needs the lens.** Without a script all prints are lit, and the whole file is there. With the keyboard, the button leads from one print to the next.
- **It is nobody's film.** The figure is a hat and a long coat. No name, picture or line of a film or a book is used here.
- [`checks/detective.test.mjs`](../../checks/detective.test.mjs) holds the clues to foottrace, and looks for the green in the pictures.
