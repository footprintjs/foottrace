# The pictures of the snow and of the clock

The film of the home page and the pictures of the pages are one world: the snow, the prints, the poles, Mia, the robot and the
sled (`src/snow/scene/`) and the clock (`src/clock/scene/`) are computed, and nothing is drawn by hand. The film runs in the
browser of the reader. The pictures are made before, so that a page with ten of them stays light.

```bash
node pictures/shoot.mjs             # the pictures of the pages, with Google Chrome (or the browser in CHROME)
node pictures/shoot.mjs why,secret  # only these
node pictures/clock.mjs             # the pictures of the clock, and the one for links in messages
```

## The pages

- `shots.ts` says what stands in each picture and how many steps it has. Step 0 is how it begins.
- `shoot.mjs` draws every step in a browser. What a step changes is cut out, and the page lays it over step 0. The files go to
  `src/shots/pictures/`, and where each part belongs goes into `src/shots/shots.json`.
- The words in the pictures come from the records (`src/shots/words.ts`). They are kept in `shots.json` too, and a test
  compares them with the records. When it fails, make the pictures again.
- Amber means one thing: this track is on the way back to an answer, or it is the one that is looked at now. Which tracks are
  on the way back comes from foottrace. A test fails if a picture lights others, and the build stops if the film does.
- Only one picture of a page moves at a time (`src/shots/play.ts`), and a button stops all of them. When a reader asks for
  less motion, each picture shows its last step.

## The clock

- `clock.ts` says what is drawn, with the same clock as in the film. The files go to `src/clock/pictures/`.
- `watch`, `marks` and `hand` are the watch that the reader turns under the film. They lie over each other, and the page turns
  the hand and lights the marks.
- `wide` and `tall` are the film for a browser that cannot draw it, or that has scripts switched off.
- `public/card.jpg` is the picture for links in messages and feeds, at 1200 × 630.

`chrome.mjs` lets the browser draw and saves the files, for both programs. `send.ts` is its other half: it runs in the browser.
