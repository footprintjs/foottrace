# The pictures of the snow

The film of the home page and the pictures of the pages are one world: the snow, the prints, the poles and the sled in
`src/home-film/scene/` are computed, and nothing is drawn by hand. The film runs in the browser of the reader. The
pictures are made before, so that a page with ten of them stays light.

```bash
node pictures/shoot.mjs             # all pictures, with Google Chrome (or the browser in CHROME)
node pictures/shoot.mjs why,secret  # only these
```

- `shots.ts` says what stands in each picture and how many steps it has. Step 0 is how it begins.
- `shoot.mjs` draws every step in a browser. What a step changes is cut out, and the page lays it over step 0. The files go to
  `src/shots/pictures/`, and where each part belongs goes into `src/shots/shots.json`.
- The words in the pictures come from the records (`src/shots/words.ts`). They are kept in `shots.json` too, and a test
  compares them with the records. When it fails, make the pictures again.
- Amber means one thing: this track is on the way back to an answer, or it is the one that is looked at now. Which tracks are
  on the way back comes from foottrace, and the build stops if the film lights others.
- Only one picture of a page moves at a time (`src/shots/play.ts`), and a button stops all of them. When a reader asks for
  less motion, each picture shows its last step.
- `public/card.jpg` is the picture for links in messages and feeds: the first words of the film at 1200 × 630, without the
  menu and the buttons.
