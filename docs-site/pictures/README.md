# The pictures of the snow, of the clock and of the detective

The film of the home page and the pictures of the pages are one world: the snow, the prints, the poles, Mia, the robot and the
sled (`src/snow/scene/`), the clock (`src/clock/scene/`) and the street of the detective (`detective.ts`) are computed, and
nothing is drawn by hand. The film runs in the browser of the reader. The pictures are made before, so that a page with ten of
them stays light.

```bash
node pictures/shoot.mjs             # the pictures of the pages, with Google Chrome (or the browser in CHROME)
node pictures/shoot.mjs why,secret  # only these
node pictures/clock.mjs             # the pictures of the clock, and the one for links in messages
node pictures/detective.mjs         # the street of the detective, and the lens
node pictures/rim.mjs               # the frames, the screws and the small dial
```

## The two looks

`looks.ts` develops each picture after it was drawn:

- **What goes back in time is a photograph of the night.** It is blue, and only a lit track keeps its colour, amber.
- **What asks why is a film in black and white.** Only a lit track has a colour, green.

A lit track means one thing: it is on the way back to an answer, or it is the one that is looked at now. Which tracks are on the
way back comes from foottrace: the build stops when that is not what the pages and the pictures show.

## The pages

- `shots.ts` says what stands in each picture and how many steps it has. Step 0 is how it begins. With the world `NOIR` it is
  a picture of the detective.
- `shoot.mjs` draws every step in a browser. What a step changes is cut out, and the page lays it over step 0. The files go to
  `src/shots/pictures/`, and where each part belongs goes into `src/shots/shots.json`.
- The words in the pictures come from the records (`src/shots/words.ts`). They are kept in `shots.json` too, and a test
  compares them with the records. When it fails, make the pictures again.
- Only one picture of a page moves at a time (`src/shots/play.ts`), and a button stops all of them. When a reader asks for
  less motion, each picture shows its last step.

## The detective

- `detective.ts` draws the street from two places, one for a phone and one for a wide window. Each picture is there twice: as
  everybody sees it, and as the lens shows it. Where the prints are comes from `src/detective/plan.ts`, and the page asks the
  same file.

## The clock

- `clock.ts` says what is drawn, with the same clock as in the film. The files go to `src/clock/pictures/`.
- `clock`, `marks`, `hand` and `pendulum` are the clock that the reader turns under the film. They lie over each other, and the
  page turns the hand, lights the marks and lets the pendulum swing.
- `wide` and `tall` are the film for a browser that cannot draw it, or that has scripts switched off.
- `public/card.jpg` is the picture for links in messages and feeds, at 1200 × 630. It shows the logo too (`public/logo.svg`).
  `public/favicon.svg` is the same logo with fewer and thicker lines, for the tab of a browser.

`chrome.mjs` lets the browser draw and saves the files, for all of these programs. `send.ts` is its other half: it runs in the browser.
